"""Queries behind the Operation Cost and Schedule reports.

Read-only. Nothing here writes to a Work Order, Job Card, Stock Entry, the
Stock Ledger or the GL - the reports read documents and add a handful of
custom columns of their own. ERPNext's own ``planned_operating_cost`` /
``actual_operating_cost`` are deliberately *not* reused: those are the
Workstation rate applied by ERPNext, whereas the figures here are this app's
budget rate (custom field, falling back to ``hour_rate``). The report labels
them separately rather than replacing them, and never writes either one.

Two different things are measured and both are reported:

* **effort** - the sum of logged operation time (``Job Card Time Log``);
* **elapsed** - the span from the earliest start to the latest finish.

Scope rule: the detail report needs a Project or a Work Order, so it can never
silently scan the whole site. The project summary passes
``require_scope=False`` because it *is* the roll-up.
"""

from collections import defaultdict

import frappe
from frappe import _
from frappe.utils import cint, flt, getdate

from erpnext_ui.planning_api.predesign_queries import resolve_company
from erpnext_ui.planning_master_data import (
	OPERATION_BUDGET_RATE_FIELD,
	OPERATION_HEAD_FIELD,
)

# Budget rate resolution, in order (mirrored by events.operations.fill_plan):
# Work Order snapshot -> Operation master -> ERPNext's Workstation ``hour_rate``.
# Everything else in the queries below is ERPNext's own data.


# ---------------------------------------------------------------------------
# Filters
# ---------------------------------------------------------------------------
def resolve_scope(filters, require_scope=True):
	"""(company, project, work_order), validated."""
	filters = filters or {}
	company = resolve_company(filters)
	project = (filters.get("project") or "").strip()
	work_order = (filters.get("work_order") or "").strip()

	if require_scope and not project and not work_order:
		frappe.throw(_("Select a Project or a Work Order to run the Operation Cost and Schedule report."))
	if project and not frappe.db.exists("Project", project):
		frappe.throw(_("Project {0} does not exist.").format(frappe.bold(project)))
	if work_order and not frappe.db.exists("Work Order", work_order):
		frappe.throw(_("Work Order {0} does not exist.").format(frappe.bold(work_order)))

	if work_order and project:
		wo_project = frappe.db.get_value("Work Order", work_order, "project")
		if wo_project and wo_project != project:
			frappe.throw(
				_("{0} belongs to Project {1}, not {2}.").format(
					frappe.bold(work_order), frappe.bold(wo_project), frappe.bold(project)
				)
			)

	return company, project, work_order


def _company_currency(company):
	return frappe.get_cached_value("Company", company, "default_currency") or ""


# ---------------------------------------------------------------------------
# Columns
# ---------------------------------------------------------------------------
def get_detail_columns():
	return [
		{
			"fieldname": "project",
			"label": _("Project"),
			"fieldtype": "Link",
			"options": "Project",
			"width": 150,
		},
		{"fieldname": "sales_order_item", "label": _("Sales Order Item Row"), "fieldtype": "Data", "width": 160},
		{"fieldname": "work_orders", "label": _("Work Orders"), "fieldtype": "Data", "width": 180},
		{"fieldname": "operations", "label": _("Operations"), "fieldtype": "Data", "width": 220},
		{"fieldname": "operation_count", "label": _("Operation Count"), "fieldtype": "Int", "width": 110},
		{"fieldname": "operation_head", "label": _("Operation Head"), "fieldtype": "Link", "options": "Operation Head", "width": 160},
		{"fieldname": "planned_start", "label": _("Planned Start Date"), "fieldtype": "Date", "width": 120},
		{"fieldname": "planned_end", "label": _("Planned End Date"), "fieldtype": "Date", "width": 120},
		{"fieldname": "work_order_start", "label": _("Work Order Start"), "fieldtype": "Datetime", "width": 160},
		{"fieldname": "work_order_start_variance", "label": _("Work Order Start Variance (Days)"), "fieldtype": "Float", "width": 150, "precision": 2},
		{"fieldname": "work_order_end", "label": _("Work Order End"), "fieldtype": "Datetime", "width": 160},
		{"fieldname": "work_order_end_variance", "label": _("Work Order End Variance (Days)"), "fieldtype": "Float", "width": 150, "precision": 2},
		{"fieldname": "actual_start", "label": _("Actual Start Date / Time"), "fieldtype": "Datetime", "width": 160},
		{"fieldname": "start_variance", "label": _("Start Variance (Days)"), "fieldtype": "Float", "width": 130, "precision": 2},
		{"fieldname": "actual_end", "label": _("Actual End Date / Time"), "fieldtype": "Datetime", "width": 160},
		{
			"fieldname": "schedule_variance",
			"label": _("End Variance (Days Late)"),
			"fieldtype": "Float",
			"width": 150,
			"precision": 2,
		},
		{
			"fieldname": "budget_rate",
			"label": _("Effective Rate / Hr"),
			"fieldtype": "Currency",
			"options": "currency",
			"width": 110,
		},
		{
			"fieldname": "rate_source",
			"label": _("Rate Source"),
			"fieldtype": "Data",
			"width": 150,
		},
		{
			"fieldname": "planned_hours",
			"label": _("Planned Hours"),
			"fieldtype": "Float",
			"width": 110,
			"precision": 2,
		},
		{
			"fieldname": "planned_cost",
			"label": _("Planned Cost"),
			"fieldtype": "Currency",
			"options": "currency",
			"width": 120,
		},
		{
			"fieldname": "actual_hours",
			"label": _("Actual Hours"),
			"fieldtype": "Float",
			"width": 110,
			"precision": 2,
		},
		{
			"fieldname": "actual_cost",
			"label": _("Actual at Budget Rate"),
			"fieldtype": "Currency",
			"options": "currency",
			"width": 140,
		},
		{
			"fieldname": "hours_variance",
			"label": _("Hours Variance"),
			"fieldtype": "Float",
			"width": 110,
			"precision": 2,
		},
		{"fieldname": "note", "label": _("Note"), "fieldtype": "Data", "width": 200},
		{"fieldname": "currency", "fieldtype": "Currency", "options": "currency", "hidden": 1},
		{"fieldname": "is_total", "fieldtype": "Check", "hidden": 1},
	]


# ---------------------------------------------------------------------------
# Detail rows
# ---------------------------------------------------------------------------
def get_detail_rows(filters, require_scope=True):
	"""Return one row per Project + Operation Head, plus a Total."""
	filters = filters or {}
	company, project, work_order = resolve_scope(filters, require_scope)
	currency = _company_currency(company)
	head_filter = (filters.get("operation_head") or "").strip()

	wo_names, projects = _scope(company, project, work_order)
	plan_by_head = _operation_schedule_plan(projects)
	op_rows = _operation_rows(company, project, work_order)
	if head_filter:
		op_rows = [row for row in op_rows if row.operation_head == head_filter]
	effort_by_id, effort_by_key = _job_card_effort(company, project, work_order, wo_names)

	grouped = {}
	for op in op_rows:
		head = op.operation_head or ""
		if head_filter and head != head_filter:
			continue
		key = (op.project or "", op.get("sales_order_item") or "", head)
		grouped.setdefault(key, []).append(op)

	rows = []
	for (proj, sales_line, head), members in grouped.items():
		plan = plan_by_head.get((proj, sales_line, head)) if sales_line else None
		row = _head_detail_row(proj, head, members, plan, effort_by_id, effort_by_key, currency)
		row["sales_order_item"] = sales_line
		rows.append(row)

	for (proj, sales_line, head), plan in sorted(plan_by_head.items()):
		if not work_order and (not sales_line or (proj, sales_line, head) not in grouped) and (not head_filter or head == head_filter):
			row = _plan_only_row(proj, head, plan, currency)
			row["sales_order_item"] = sales_line
			rows.append(row)

	rows.sort(key=lambda r: (r["project"] or "", r.get("sales_order_item") or "", r["operation_head"] or ""))
	rows.append(_total_row(rows, currency))

	stats = _stats(
		op_rows,
		rows,
		effort_by_id,
		effort_by_key,
		company=company,
		project=project,
		work_order=work_order,
		wo_names=wo_names,
	)
	return rows, stats


def _head_detail_row(project, operation_head, operations, plan, effort_by_id, effort_by_key, currency):
	"""Aggregate all operations under a head to the plan's Project/head grain."""
	planned_hours = 0.0
	planned_cost = 0.0
	actual_hours = 0.0
	actual_cost = 0.0
	all_efforts = []
	rate_sources = set()
	has_missing_rate = False
	planned_starts = []
	planned_ends = []
	preferred_starts = []
	preferred_ends = []
	work_orders = set()
	operation_names = set()

	for op in operations:
		work_orders.add(op.work_order)
		operation_names.add(op.operation)
		row_planned_hours = flt(op.time_in_mins) / 60.0
		rate = flt(op.budget_rate)
		efforts = _efforts_for(op, effort_by_id, effort_by_key)
		all_efforts.extend(efforts)
		row_actual_hours = sum(flt(e["effort_mins"]) for e in efforts) / 60.0
		planned_hours += row_planned_hours
		planned_cost += row_planned_hours * rate
		actual_hours += row_actual_hours
		actual_cost += row_actual_hours * rate
		if (row_planned_hours or row_actual_hours) and rate:
			rate_sources.add(_rate_source(rate, op.get("custom_rate")))
		elif row_planned_hours or row_actual_hours:
			has_missing_rate = True
		if op.planned_start:
			planned_starts.append(getdate(op.planned_start))
		if op.planned_end:
			planned_ends.append(getdate(op.planned_end))
		if op.get("preferred_start"):
			preferred_starts.append(op.get("preferred_start"))
		if op.get("preferred_end"):
			preferred_ends.append(op.get("preferred_end"))

	planned_start = (plan or {}).get("start_date") or _min(planned_starts)
	planned_end = (plan or {}).get("end_date") or _max(planned_ends)
	actual_start = _min(e["actual_start"] for e in all_efforts)
	actual_end = _max(e["actual_end"] for e in all_efforts)
	work_order_start = _min(preferred_starts)
	work_order_end = _max(preferred_ends)
	effective_rate = planned_cost / planned_hours if planned_hours else (actual_cost / actual_hours if actual_hours else 0.0)
	if len(rate_sources) > 1 or (rate_sources and has_missing_rate):
		rate_source = _("Mixed / some rates missing")
	elif rate_sources:
		rate_source = next(iter(rate_sources))
	else:
		rate_source = _("No Rate") if has_missing_rate else ""

	return {
		"project": project,
		"work_orders": ", ".join(sorted(name for name in work_orders if name)),
		"operations": ", ".join(sorted(name for name in operation_names if name)),
		"operation_count": len(operations),
		"operation_head": operation_head,
		"budget_rate": flt(effective_rate, 2),
		"rate_source": rate_source,
		"planned_hours": flt(planned_hours, 2),
		"planned_cost": flt(planned_cost, 2),
		"actual_hours": flt(actual_hours, 2),
		"actual_cost": flt(actual_cost, 2),
		"hours_variance": flt(actual_hours - planned_hours, 2),
		"planned_start": planned_start,
		"planned_end": planned_end,
		"work_order_start": work_order_start,
		"work_order_end": work_order_end,
		"work_order_start_variance": _date_variance(plan.get("start_date"), work_order_start) if len(operations) == 1 and plan and plan.get("start_date") and work_order_start else None,
		"work_order_end_variance": _date_variance(plan.get("end_date"), work_order_end) if len(operations) == 1 and plan and plan.get("end_date") and work_order_end else None,
		"actual_start": actual_start,
		"start_variance": _date_variance(planned_start, actual_start),
		"actual_end": actual_end,
		"schedule_variance": _date_variance(planned_end, actual_end),
		"has_missing_rate": has_missing_rate,
		"note": _row_note(effective_rate, all_efforts, planned_start, planned_end),
		"currency": currency,
	}

def _rate_source(budget_rate, custom_rate):
	"""Which of the two rates actually priced the row.

	``custom_rate`` is the raw budget-rate expression (Work Order snapshot ->
	Operation master); ``budget_rate`` is that with ERPNext's Workstation
	``hour_rate`` appended. The label must never let a fallback look like a
	rate somebody deliberately entered.
	"""
	if not budget_rate:
		return ""
	return _("Budget Rate") if flt(custom_rate) else _("Workstation hour_rate")


def _plan_only_row(project, operation_head, plan, currency):
	return {
		"project": project,
		"work_orders": "",
		"operations": "",
		"operation_count": 0,
		"operation_head": operation_head,
		"budget_rate": 0.0,
		"rate_source": "",
		"planned_hours": 0.0,
		"planned_cost": 0.0,
		"actual_hours": 0.0,
		"actual_cost": 0.0,
		"hours_variance": 0.0,
		"planned_start": plan.get("start_date") or "",
		"planned_end": plan.get("end_date") or "",
		"actual_start": "",
		"start_variance": 0.0,
		"actual_end": "",
		"schedule_variance": 0.0,
		"has_missing_rate": False,
		"note": _("Planned dates only; no Work Order operation or Job Card actuals under this head yet"),
		"currency": currency,
	}


def _total_row(rows, currency):
	"""One Total row. Dates stay blank - a summed date means nothing."""
	sum_fields = (
		"planned_hours",
		"planned_cost",
		"actual_hours",
		"actual_cost",
		"hours_variance",
		"start_variance",
		"schedule_variance",
	)
	total = {field: flt(sum(flt(r.get(field)) for r in rows), 2) for field in sum_fields}
	return {
		"project": _("Total"),
		"work_orders": "",
		"operations": "",
		"operation_count": sum(cint(r.get("operation_count")) for r in rows),
		"operation_head": "",
		"budget_rate": 0.0,
		"rate_source": "",
		"planned_start": "",
		"planned_end": "",
		"actual_start": "",
		"start_variance": 0.0,
		"actual_end": "",
		"note": "",
		"currency": currency,
		"is_total": 1,
		**total,
	}

def _row_note(budget_rate, efforts, planned_start, planned_end):
	if not budget_rate:
		return _("No budget rate - cost columns are 0")
	if not _has_logged_time(efforts):
		return _("No Job Card time yet")
	if any(e["open_log"] for e in efforts):
		return _("Time log still open")
	if not planned_start or not planned_end:
		return _("No planned schedule")
	return ""


def _has_logged_time(efforts):
	"""True once a Job Card actually recorded something.

	A Job Card that exists but has no minutes and no start/finish is *not*
	evidence of work - it is a card somebody created. Reported as "no time
	yet" rather than as a completed zero-hour operation.
	"""
	return any(flt(e.get("effort_mins")) or e.get("actual_start") or e.get("actual_end") for e in efforts)


def _date_variance(planned_date, actual_datetime):
	"""Actual calendar date minus planned date. Positive means late, in days."""
	if not planned_date or not actual_datetime:
		return 0.0
	return float((getdate(actual_datetime) - getdate(planned_date)).days)


def _min(values):
	values = [v for v in values if v]
	return min(values) if values else ""


def _max(values):
	values = [v for v in values if v]
	return max(values) if values else ""


# ---------------------------------------------------------------------------
# Source queries
# ---------------------------------------------------------------------------
def _scope(company, project, work_order):
	"""``(work order names, projects)`` of the report scope.

	Work Orders are only fetched as a name list when the scope is small
	(one project / one Work Order); a company-wide roll-up keeps the SQL
	company-scoped instead of building an ``IN`` list of thousands, and
	picks its projects from Work Orders and Operation Schedule Plans, so plans
	without Work Orders still appear in the report.

	Draft Work Orders are included on purpose: they carry the planned half of
	the schedule before anything is submitted, and they simply report no
	actuals. Cancelled Work Orders (``docstatus = 2``) are excluded.
	"""
	if not work_order and not project:
		wo_projects = {
			row.project
			for row in frappe.db.sql(
				"""
				SELECT DISTINCT project FROM `tabWork Order`
				WHERE docstatus < 2 AND company = %(company)s
					AND IFNULL(project, '') != ''
				""",
				{"company": company},
				as_dict=True,
			)
			if row.project
		}

		# Include project schedules that have not produced a Work Order yet.
		if frappe.db.exists("DocType", "Operation Schedule Plan"):
			schedule_projects = frappe.db.sql(
				"""
				SELECT DISTINCT s.project
				FROM `tabOperation Schedule Plan` s
				JOIN `tabProject` p ON p.name = s.project
				WHERE s.docstatus < 2 AND p.company = %(company)s
					AND IFNULL(s.project, '') != ''
				""",
				{"company": company},
				as_dict=True,
			)
			wo_projects.update(row.project for row in schedule_projects if row.project)
		return [], sorted(wo_projects)

	filters = {"docstatus": ("<", 2), "company": company}
	if work_order:
		filters["name"] = work_order
	else:
		filters["project"] = project

	rows = frappe.get_all("Work Order", filters=filters, fields=["name", "project"], order_by="name")
	projects = [project] if project else sorted({row.project for row in rows if row.project})
	return [row.name for row in rows], projects


def _operation_rows(company, project, work_order):
	"""Work Order operation rows, heads resolved, rates in place.

	Head/rate columns are read as *Work Order snapshot, falling back to the
	Operation master* - which is what keeps rows created before the snapshots
	existed reportable. The expressions are only generated for fields that
	have actually been migrated in.
	"""
	where = ["op.parenttype = 'Work Order'", "wo.docstatus < 2", "wo.company = %(company)s"]
	params = {"company": company}
	if work_order:
		where.append("wo.name = %(work_order)s")
		params["work_order"] = work_order
	elif project:
		where.append("wo.project = %(project)s")
		params["project"] = project

	meta_wo = frappe.get_meta("Work Order Operation", cached=True)
	meta_op = frappe.get_meta("Operation", cached=True)

	def head_expr(fieldname):
		"""``COALESCE(Work Order snapshot, Operation master)`` for one text field.

		Only generated for columns that actually exist, so a site that has not
		migrated the custom fields yet still runs the report.
		"""
		aliases = []
		if meta_wo.has_field(fieldname):
			aliases.append(f"op.{fieldname}")
		if meta_op.has_field(fieldname):
			aliases.append(f"om.{fieldname}")
		if fieldname == OPERATION_HEAD_FIELD:
			for alias, meta in (("op", meta_wo), ("om", meta_op)):
				for legacy_field in ("custom_operation_cost_head", "custom_operation_schedule_head"):
					if meta.has_field(legacy_field):
						aliases.append(f"{alias}.{legacy_field}")

		if not aliases:
			return "''"
		expr = ", ".join(f"NULLIF({alias}, '')" for alias in aliases)
		return expr if len(aliases) == 1 else f"COALESCE({expr})"

	def custom_rate_parts():
		"""The custom budget rate columns that exist on this site."""
		parts = []
		if meta_wo.has_field(OPERATION_BUDGET_RATE_FIELD):
			parts.append(f"NULLIF(op.{OPERATION_BUDGET_RATE_FIELD}, 0)")
		if meta_op.has_field(OPERATION_BUDGET_RATE_FIELD):
			parts.append(f"NULLIF(om.{OPERATION_BUDGET_RATE_FIELD}, 0)")
		return parts

	def custom_rate_expr():
		"""Work Order snapshot -> Operation master -> NULL (nobody has set one)."""
		parts = custom_rate_parts()
		return f"COALESCE({', '.join(parts)})" if parts else "NULL"

	def rate_expr():
		"""custom rate, falling back to ERPNext's Workstation ``hour_rate``.

		Work Order snapshot -> Operation master -> ``hour_rate``, applied at
		read time (see the module docstring). The fallback is reported too
		through ``rate_source``, never hidden.
		"""
		return f"COALESCE({custom_rate_expr()}, NULLIF(op.hour_rate, 0), 0)"

	columns = [
		"wo.name AS work_order",
		"wo.project AS project",
		"wo.sales_order_item AS sales_order_item",
		"op.name AS wo_operation",
		"op.idx AS idx",
		"op.operation AS operation",
		"op.time_in_mins AS time_in_mins",
		"op.planned_start_time AS planned_start",
		"op.planned_end_time AS planned_end",
		"op.custom_preferred_start AS preferred_start" if meta_wo.has_field("custom_preferred_start") else "NULL AS preferred_start",
		"op.custom_preferred_end AS preferred_end" if meta_wo.has_field("custom_preferred_end") else "NULL AS preferred_end",
		f"{head_expr(OPERATION_HEAD_FIELD)} AS operation_head",
		f"{rate_expr()} AS budget_rate",
		f"{custom_rate_expr()} AS custom_rate",
	]

	return frappe.db.sql(
		"""
		SELECT {columns}
		FROM `tabWork Order Operation` op
		JOIN `tabWork Order` wo ON wo.name = op.parent
		LEFT JOIN `tabOperation` om ON om.name = op.operation
		WHERE {where}
		ORDER BY wo.name, op.idx
		""".format(columns=",\n\t\t\t".join(columns), where=" AND ".join(where)),
		params,
		as_dict=True,
	)


def _job_card_effort(company, project, work_order, wo_names):
	"""``(by operation_id, by (work_order, operation))`` of Job Card effort.

	Primary key is ``Job Card.operation_id`` - the Work Order Operation name
	set by ``create_job_card()``. Job Cards created without it (corrective
	ones, or a hand-made card) fall back to ``(work_order, operation)``.
	Both maps are returned so the report can tell an unlinked card from a
	missing one instead of silently dropping actuals.
	"""
	filters = {
		"docstatus": ("<", 2),
		"is_corrective_job_card": 0,
		"company": company,
	}
	if work_order:
		filters["work_order"] = work_order
	elif project:
		if not wo_names:
			return {}, {}
		filters["work_order"] = ("in", tuple(wo_names))

	jobs = frappe.get_all(
		"Job Card",
		filters=filters,
		fields=[
			"name",
			"work_order",
			"operation",
			"operation_id",
		],
	)
	if not jobs:
		return {}, {}

	# One grouped query for the effort and the elapsed span, restricted to
	# the Job Cards already selected above.
	job_names = tuple(job.name for job in jobs)
	effort = {}
	for row in frappe.db.sql(
		"""
		SELECT tl.parent,
			SUM(IFNULL(tl.time_in_mins, 0)) AS effort_mins,
			MIN(NULLIF(tl.from_time, '')) AS first_start,
			MAX(NULLIF(tl.to_time, '')) AS last_end,
			SUM(CASE WHEN IFNULL(tl.to_time, '') = '' THEN 1 ELSE 0 END) AS open_logs
		FROM `tabJob Card Time Log` tl
		WHERE tl.parent IN %(job_names)s
		GROUP BY tl.parent
		""",
		{"job_names": job_names},
		as_dict=True,
	):
		effort[row.parent] = row

	by_id = defaultdict(list)
	by_key = defaultdict(list)
	for job in jobs:
		log = effort.get(job.name)
		# Actual effort is defined by Job Card time logs. A header total is not
		# a substitute for logged operation time.
		effort_mins = flt(log.effort_mins) if log else 0.0

		agg = {
			"work_order": job.work_order,
			"operation": job.operation,
			"effort_mins": effort_mins,
			"actual_start": log.first_start if log else None,
			"actual_end": log.last_end if log else None,
			"open_log": bool(log and flt(log.open_logs)),
		}
		if job.operation_id:
			by_id[job.operation_id].append(agg)
		else:
			by_key[(job.work_order, job.operation)].append(agg)

	return dict(by_id), dict(by_key)


def _operation_schedule_plan(projects):
	"""Return dates by project, exact sales line and head; skip ambiguous plans."""
	if not projects or not frappe.db.exists("DocType", "Operation Schedule Plan"):
		return {}
	project_set = set(projects)
	headers = frappe.get_all(
		"Operation Schedule Plan",
		filters={"docstatus": 1},
		fields=["name", "project", "sales_order_item", "modified"],
		order_by="modified desc, name desc",
	)
	selected = {}
	for header in headers:
		if header.project in project_set:
			key = (header.project, header.sales_order_item or "")
			selected.setdefault(key, []).append(header.name)
	# Multiple active plans have no defined precedence. Do not guess.
	selected = {key: names[0] for key, names in selected.items() if len(names) == 1}
	if not selected:
		return {}
	rows = frappe.get_all(
		"Operation Schedule Plan Item",
		filters={"parent": ("in", tuple(selected.values())), "parenttype": "Operation Schedule Plan"},
		fields=["parent", "operation_head", "start_date", "end_date"],
	)
	key_of = {name: key for key, name in selected.items()}
	by_head = {}
	for row in rows:
		key = key_of.get(row.parent)
		if not key or not row.operation_head:
			continue
		entry = by_head.setdefault((*key, row.operation_head), {"start_date": row.start_date, "end_date": row.end_date})
		if row.start_date and (not entry["start_date"] or row.start_date < entry["start_date"]):
			entry["start_date"] = row.start_date
		if row.end_date and (not entry["end_date"] or row.end_date > entry["end_date"]):
			entry["end_date"] = row.end_date
	return by_head


# ---------------------------------------------------------------------------
# Message / statistics
# ---------------------------------------------------------------------------
def _efforts_for(op, effort_by_id, effort_by_key):
	"""All Job Card entries for one Work Order operation row."""
	return effort_by_id.get(op.wo_operation) or effort_by_key.get((op.work_order, op.operation)) or []


def _stats(op_rows, rows, effort_by_id, effort_by_key, company, project, work_order, wo_names):
	linked = sum(1 for op in op_rows if _has_logged_time(_efforts_for(op, effort_by_id, effort_by_key)))
	job_cards = sum(len(v) for v in effort_by_id.values()) + sum(len(v) for v in effort_by_key.values())

	corrective = _corrective_count(company, project, work_order, wo_names)

	return {
		"company": company,
		"project": project,
		"work_order": work_order,
		"operations": len(op_rows),
		"operations_with_effort": linked,
		"job_cards": job_cards,
		"work_orders": len(wo_names) if wo_names else len({op.work_order for op in op_rows}),
		"no_rate": sum(
			1
			for r in rows
			if not r.get("is_total")
			and (r.get("planned_hours") or r.get("actual_hours"))
			and r.get("has_missing_rate")
		),
		"no_schedule": sum(
			1
			for r in rows
			if not r.get("is_total")
			and (r.get("operation_count") or r.get("operation_head"))
			and (not r.get("planned_start") or not r.get("planned_end"))
		),
		"unlinked_job_cards": _unlinked_job_card_count(effort_by_id, effort_by_key, op_rows),
		"corrective_excluded": corrective,
		"draft_work_orders": _draft_count(company, project, work_order, wo_names),
	}


def _draft_count(company, project, work_order, wo_names):
	"""Draft Work Orders in scope - planned columns only, no actuals."""
	filters = {"company": company, "docstatus": 0}
	if work_order:
		filters["name"] = work_order
	elif project:
		if not wo_names:
			return 0
		filters["name"] = ("in", tuple(wo_names))
	return frappe.db.count("Work Order", filters)


def _corrective_count(company, project, work_order, wo_names):
	filters = {"company": company, "is_corrective_job_card": 1, "docstatus": ("<", 2)}
	if work_order:
		filters["work_order"] = work_order
	elif project:
		if not wo_names:
			return 0
		filters["work_order"] = ("in", tuple(wo_names))
	return frappe.db.count("Job Card", filters)


def _unlinked_job_card_count(effort_by_id, effort_by_key, op_rows):
	"""Job Cards that resolved to no Work Order operation row at all."""
	known_ids = {op.wo_operation for op in op_rows}
	known_keys = {(op.work_order, op.operation) for op in op_rows}

	unlinked = 0
	for job_card_id in effort_by_id:
		if job_card_id not in known_ids:
			unlinked += len(effort_by_id[job_card_id])
	for key, entries in effort_by_key.items():
		if key not in known_keys:
			unlinked += len(entries)
	return unlinked


def build_detail_message(stats):
	"""Plain-language caveats. Every number in a row has a matching warning."""
	scope = (
		stats.get("work_order")
		or stats.get("project")
		or _("every project of {0}").format(stats.get("company") or "-")
	)
	lines = [
		_(
			"Scope: {0} - {1} Work Order(s), {2} operation(s) in the selected head groups, "
			"{3} with logged Job Card "
			"time ({4} Job Card(s) matched)."
		).format(
			scope,
			stats["work_orders"],
			stats["operations"],
			stats["operations_with_effort"],
			stats["job_cards"],
		),
		_(
			"Effort = sum of Job Card time log minutes; elapsed = earliest start to latest "
			"finish. Only effort drives Actual Hours; both feed the schedule columns."
		),
		_(
			"Cost columns use the budget rate in this order: the row's own rate (Work Order "
			"snapshot), then the Operation's, then ERPNext's Workstation hour rate - all in "
			"company currency. ERPNext's operating cost fields are neither read nor changed "
			"here. Actual at Budget Rate is an effort indicator, not payroll and not a "
			"financial actual."
		),
	]
	if stats.get("draft_work_orders"):
		lines.append(
			_(
				"{0} of the Work Order(s) are still drafts: their planned columns are shown, "
				"and their actuals stay empty until Job Cards exist."
			).format(stats["draft_work_orders"])
		)
	if stats["unlinked_job_cards"]:
		lines.append(
			_(
				"{0} Job Card(s) could not be matched to a Work Order operation and are "
				"missing from the actuals."
			).format(stats["unlinked_job_cards"])
		)
	if stats["corrective_excluded"]:
		lines.append(
			_("{0} corrective Job Card(s) excluded from the actuals.").format(stats["corrective_excluded"])
		)
	if stats["no_rate"]:
		lines.append(
			_(
				"{0} Operation Head group(s) include planned or actual hours without a rate - neither "
				"the custom budget rate nor the Workstation hour rate is set for some operation(s), "
				"so those portions of cost read 0. "
				"Set the rate on the Operation, on the Work Order row, or on the Workstation."
			).format(stats["no_rate"])
		)
	if stats["no_schedule"]:
		lines.append(
			_(
				"{0} row(s) have no planned Start Date or End Date in the Operation Schedule Plan "
				"or the Work Order."
			).format(stats["no_schedule"])
		)
	lines.append(
		_(
			"Operation Schedule Plan dates and Job Card actual timestamps are grouped by Project, "
			"Sales Order line and Operation Head. Unlinked plans are not matched to Work Orders; "
			"ambiguous plans are omitted. Actual start is earliest and actual end is latest across operations."
		)
	)
	lines.append(
		_(
			"Material heads are not shown here - use PreDesign Cost Variance. Operation and "
			"material heads are never mixed in one grouping."
		)
	)
	return "\n".join(lines)


# ---------------------------------------------------------------------------
# Project summary
# ---------------------------------------------------------------------------
SUMMARY_FIELDS = (
	"planned_hours",
	"planned_cost",
	"actual_hours",
	"actual_cost",
	"hours_variance",
	"schedule_variance",
)


def get_summary_columns():
	return [
		{
			"fieldname": "project",
			"label": _("Project"),
			"fieldtype": "Link",
			"options": "Project",
			"width": 180,
		},
		{"fieldname": "work_orders", "label": _("Work Orders"), "fieldtype": "Int", "width": 90},
		{"fieldname": "operations", "label": _("Operations"), "fieldtype": "Int", "width": 90},
		{
			"fieldname": "planned_hours",
			"label": _("Planned Hours"),
			"fieldtype": "Float",
			"width": 110,
			"precision": 2,
		},
		{
			"fieldname": "planned_cost",
			"label": _("Planned Cost"),
			"fieldtype": "Currency",
			"options": "currency",
			"width": 120,
		},
		{
			"fieldname": "actual_hours",
			"label": _("Actual Hours"),
			"fieldtype": "Float",
			"width": 110,
			"precision": 2,
		},
		{
			"fieldname": "actual_cost",
			"label": _("Actual at Budget Rate"),
			"fieldtype": "Currency",
			"options": "currency",
			"width": 140,
		},
		{
			"fieldname": "hours_variance",
			"label": _("Hours Variance"),
			"fieldtype": "Float",
			"width": 110,
			"precision": 2,
		},
		{"fieldname": "late_operations", "label": _("Late Operation Heads"), "fieldtype": "Int", "width": 100},
		{"fieldname": "planned_start", "label": _("Planned Start (Earliest)"), "fieldtype": "Date", "width": 140},
		{"fieldname": "planned_end", "label": _("Planned Finish (Latest)"), "fieldtype": "Date", "width": 150},
		{"fieldname": "actual_start", "label": _("Actual Start (Earliest)"), "fieldtype": "Datetime", "width": 160},
		{"fieldname": "actual_end", "label": _("Actual Finish (Latest)"), "fieldtype": "Datetime", "width": 160},
		{"fieldname": "currency", "fieldtype": "Currency", "options": "currency", "hidden": 1},
		{"fieldname": "is_total", "fieldtype": "Check", "hidden": 1},
	]


def _work_order_counts_by_project(company, project=None):
	"""Count all in-scope non-cancelled Work Orders, including ones without operations."""
	where = ["company = %(company)s", "docstatus < 2", "IFNULL(project, '') != ''"]
	params = {"company": company}
	if project:
		where.append("project = %(project)s")
		params["project"] = project
	return {
		row.project: cint(row.work_orders)
		for row in frappe.db.sql(
			"SELECT project, COUNT(*) AS work_orders FROM `tabWork Order` WHERE "
			+ " AND ".join(where)
			+ " GROUP BY project",
			params,
			as_dict=True,
		)
	}


def get_summary_rows(filters):
	"""``(rows, stats)``: one row per Project plus a Total.

	Built from the detail rows, so the summary can never disagree with the
	detail report it summarises.
	"""
	detail_rows, stats = get_detail_rows(filters, require_scope=False)
	if not detail_rows:
		return [], stats

	by_project = defaultdict(
		lambda: {
			"work_orders": set(),
			"operations": 0,
			"late_operations": 0,
			"planned_start": "",
			"planned_end": "",
			"actual_start": "",
			"actual_end": "",
			**{field: 0.0 for field in SUMMARY_FIELDS},
		}
	)
	for row in detail_rows:
		if row.get("is_total"):
			continue
		bucket = by_project[row.get("project") or ""]
		for name in (row.get("work_orders") or "").split(", "):
			if name:
				bucket["work_orders"].add(name)
		bucket["operations"] += cint(row.get("operation_count"))
		if flt(row.get("schedule_variance")) > 0:
			bucket["late_operations"] += 1
		if row.get("planned_start"):
			value = getdate(row["planned_start"])
			if not bucket["planned_start"] or value < bucket["planned_start"]:
				bucket["planned_start"] = value
		if row.get("planned_end"):
			value = getdate(row["planned_end"])
			if not bucket["planned_end"] or value > bucket["planned_end"]:
				bucket["planned_end"] = value
		if row.get("actual_start") and (not bucket["actual_start"] or row["actual_start"] < bucket["actual_start"]):
			bucket["actual_start"] = row["actual_start"]
		if row.get("actual_end") and (not bucket["actual_end"] or row["actual_end"] > bucket["actual_end"]):
			bucket["actual_end"] = row["actual_end"]
		for field in SUMMARY_FIELDS:
			bucket[field] += flt(row.get(field))

	currency = detail_rows[0].get("currency") or ""
	company, project, _work_order = resolve_scope(filters, require_scope=False)
	work_order_counts = _work_order_counts_by_project(company, project)
	rows = []
	totals = {"work_orders": 0, "operations": 0, "late_operations": 0, **{f: 0.0 for f in SUMMARY_FIELDS}}
	for project in sorted(by_project):
		bucket = by_project[project]
		entry = {
			"project": project,
			"work_orders": work_order_counts.get(project, len(bucket["work_orders"])),
			"operations": bucket["operations"],
			"late_operations": bucket["late_operations"],
			"planned_start": bucket["planned_start"],
			"planned_end": bucket["planned_end"],
			"actual_start": bucket["actual_start"],
			"actual_end": bucket["actual_end"],
			"currency": currency,
			**{field: flt(bucket[field], 2) for field in SUMMARY_FIELDS},
		}
		rows.append(entry)
		totals["work_orders"] += entry["work_orders"]
		totals["operations"] += entry["operations"]
		totals["late_operations"] += entry["late_operations"]
		for field in SUMMARY_FIELDS:
			totals[field] += entry[field]

	rows.append(
		{
			"project": _("Total"),
			"work_orders": totals["work_orders"],
			"operations": totals["operations"],
			"late_operations": totals["late_operations"],
			"planned_start": "",
			"planned_end": "",
			"actual_start": "",
			"actual_end": "",
			"currency": currency,
			"is_total": 1,
			**{field: flt(totals[field], 2) for field in SUMMARY_FIELDS},
		}
	)
	return rows, stats
