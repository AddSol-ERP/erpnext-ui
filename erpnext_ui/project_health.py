"""Permission-checked Project health summaries and Administrator thresholds."""

import frappe
from frappe import _
from frappe.utils import cint, flt, getdate, nowdate

from erpnext_ui.planning_api.operation_queries import get_summary_rows as get_schedule_summary
from erpnext_ui.planning_api.predesign_queries import (
	REPORT_ROLES,
	default_cost_head,
	get_actual_rows,
	get_committed_rows,
	get_predesign_rows,
)

SETTINGS_DOCTYPE = "Project Health Settings"
MAX_PROJECTS = 20
DEFAULTS = {
	"cost_warning_percent": 5,
	"cost_critical_percent": 10,
	"schedule_warning_days": 1,
	"schedule_critical_days": 8,
	"quality_pending_warning_count": 1,
	"quality_rejected_critical_count": 1,
}
SETTINGS_FIELDS = set(DEFAULTS)


def _require_settings_access():
	if frappe.session.user == "Administrator" or frappe.has_role("System Manager"):
		return
	frappe.throw(
		_("Only an Administrator or System Manager can change Project health thresholds."),
		frappe.PermissionError,
	)


def _settings():
	if not frappe.db.exists("DocType", SETTINGS_DOCTYPE):
		return dict(DEFAULTS)
	settings = frappe.get_single(SETTINGS_DOCTYPE)
	return {
		field: settings.get(field) if settings.get(field) is not None else default
		for field, default in DEFAULTS.items()
	}


def _traffic_light(value, warning, critical):
	if value >= critical:
		return "red"
	if value >= warning:
		return "orange"
	return "green"


@frappe.whitelist(allow_guest=False)
def get_project_health_settings():
	"""Read Project health thresholds; the settings screen is admin-only."""
	_require_settings_access()
	return _settings()


@frappe.whitelist(allow_guest=False)
def save_project_health_settings(payload=None):
	"""Save only the explicit Project health threshold allowlist."""
	_require_settings_access()
	values = frappe.parse_json(payload) if isinstance(payload, str) else payload
	if not isinstance(values, dict):
		frappe.throw(_("Settings must be an object."))
	unknown = set(values) - SETTINGS_FIELDS
	if unknown:
		frappe.throw(_("Unknown Project health settings: {0}").format(", ".join(sorted(unknown))))
	settings = frappe.get_single(SETTINGS_DOCTYPE)
	for field in SETTINGS_FIELDS:
		if field in values:
			settings.set(field, values[field])
	settings.save()
	return _settings()


def _empty_health():
	return {
		"cost": {"status": "no_data", "over_budget_percent": None},
		"quality": {"status": "no_data", "accepted": 0, "rejected": 0, "pending": 0},
		"schedule": {"status": "no_data", "days_late": None},
		"operation_progress": {"status": "no_data", "operational_percent": None, "financial_percent": None},
	}


def _can_read_project_costs():
	return frappe.session.user == "Administrator" or bool(set(frappe.get_roles()) & set(REPORT_ROLES))


def _cost_summaries(projects):
	"""Batch the four existing cost layers by company; commitments and invoices are not added together."""
	results = {}
	by_company = {}
	for project in projects:
		by_company.setdefault(project.company, []).append(project.name)
	default_head = default_cost_head()
	for company, names in by_company.items():
		layers = {name: {"budget": 0.0, "committed": 0.0, "actual": 0.0} for name in names}
		for rows, key in (
			(get_predesign_rows(names, default_head, False), "budget"),
			(get_committed_rows(company, names, default_head, None, False), "committed"),
			(get_actual_rows(company, names, default_head, None, False, False), "actual"),
		):
			for row in rows:
				if row.get("project") in layers:
					layers[row.project][key] += flt(row.get("amount"))
		for name, amounts in layers.items():
			budget = amounts["budget"]
			if budget <= 0:
				continue
			# PO commitment and PI actual overlap; use the larger exposure instead of double-counting it.
			exposure = max(amounts["committed"], amounts["actual"])
			results[name] = max(0.0, (exposure - budget) * 100.0 / budget)
	return results


def _schedule_summaries(projects):
	results = {}
	today = getdate(nowdate())
	for project in projects:
		if not project.company:
			continue
		rows, _stats = get_schedule_summary({"company": project.company, "project": project.name})
		row = next((item for item in rows if item.get("project") == project.name), None)
		planned_end = (row or {}).get("planned_end") or project.get("expected_end_date")
		if not planned_end:
			continue
		actual_end = (row or {}).get("actual_end")
		if actual_end:
			comparison_date = getdate(actual_end)
		elif (project.get("status") or "").lower() == "completed":
			comparison_date = getdate(planned_end)
		else:
			comparison_date = today
		results[project.name] = max(0, (comparison_date - getdate(planned_end)).days)
	return results


def _quality_counts(project_names):
	"""Count submitted/rejected and draft inspections linked to Project Work Orders or their Job Cards."""
	if not (
		frappe.has_permission("Quality Inspection", "read")
		and frappe.has_permission("Work Order", "read")
		and frappe.has_permission("Job Card", "read")
	):
		return {}
	rows = frappe.db.sql(
		"""
		SELECT COALESCE(direct_wo.project, job_wo.project) AS project,
			qi.status, qi.docstatus, COUNT(*) AS count
		FROM `tabQuality Inspection` qi
		LEFT JOIN `tabWork Order` direct_wo
			ON qi.reference_type = 'Work Order' AND qi.reference_name = direct_wo.name
		LEFT JOIN `tabJob Card` jc
			ON qi.reference_type = 'Job Card' AND qi.reference_name = jc.name
		LEFT JOIN `tabWork Order` job_wo ON jc.work_order = job_wo.name
		WHERE qi.docstatus < 2
			AND COALESCE(direct_wo.project, job_wo.project) IN %(projects)s
		GROUP BY COALESCE(direct_wo.project, job_wo.project), qi.status, qi.docstatus
		""",
		{"projects": tuple(project_names)},
		as_dict=True,
	)
	counts = {}
	for row in rows:
		entry = counts.setdefault(row.project, {"accepted": 0, "rejected": 0, "pending": 0})
		if cint(row.docstatus) == 0:
			entry["pending"] += cint(row.get("count"))
		elif row.status == "Rejected":
			entry["rejected"] += cint(row.get("count"))
		else:
			entry["accepted"] += cint(row.get("count"))
	return counts


def operation_progress_summaries(projects):
	"""Weight finished operation contributions by each submitted Work Order quantity.

	Only records returned by permission-aware list queries contribute. A Job Card
	marks its operation complete when its submitted status is Completed; older
	cards without ``operation_id`` match by Work Order + Operation.
	"""
	if not projects or not (
		frappe.has_permission("Work Order", "read") and frappe.has_permission("Job Card", "read")
	):
		return {}
	operation_meta = frappe.get_meta("Work Order Operation", cached=True)
	progress_fields = ("custom_operation_percent", "custom_finance_percent")
	if not all(operation_meta.has_field(field) for field in progress_fields):
		return {}
	work_orders = frappe.get_list(
		"Work Order",
		filters={"project": ["in", [project.name for project in projects]], "docstatus": 1},
		fields=["name", "project", "qty"],
		limit_page_length=0,
	)
	if not work_orders:
		return {}
	work_order_names = [row.name for row in work_orders]
	# Parent Work Orders came from get_list above, which applies document read permissions.
	operations = frappe.get_all(
		"Work Order Operation",
		filters={"parent": ["in", work_order_names], "parenttype": "Work Order"},
		fields=["name", "parent", "operation", "sequence_id", "bom", "custom_operation_percent", "custom_finance_percent"],
	)
	if not operations:
		return {}
	# Older submitted Work Orders retain zero-valued custom fields because snapshots
	# are intentionally immutable. Resolve those legacy zeroes from readable source
	# BOM/Routing rows at read time so finished work can still contribute progress.
	weights_by_bom = _source_operation_weights(operations)
	job_cards = frappe.get_list(
		"Job Card",
		filters={
			"work_order": ["in", work_order_names],
			"docstatus": 1,
			"status": "Completed",
			"is_corrective_job_card": 0,
		},
		fields=["work_order", "operation", "operation_id"],
		limit_page_length=0,
	)
	finished_ids = {row.operation_id for row in job_cards if row.operation_id}
	finished_keys = {(row.work_order, row.operation) for row in job_cards if not row.operation_id}
	by_work_order = {}
	for row in operations:
		finished = row.name in finished_ids or (row.parent, row.operation) in finished_keys
		progress = by_work_order.setdefault(row.parent, [0, 0])
		if finished:
			fallback = weights_by_bom.get((row.bom, row.operation, row.sequence_id), (0, 0))
			progress[0] += flt(row.custom_operation_percent) or fallback[0]
			progress[1] += flt(row.custom_finance_percent) or fallback[1]
	weights = {row.name: max(flt(row.qty), 0) for row in work_orders}
	weighted = {project.name: [0, 0, 0, 0] for project in projects}
	for order in work_orders:
		weight = weights[order.name]
		if weight <= 0:
			continue
		progress = by_work_order.get(order.name)
		if progress is None:
			continue
		entry = weighted[order.project]
		# Multi-level Work Orders can contain operations from more than one BOM;
		# cap each measure at 100 before combining production quantities.
		entry[0] += min(progress[0], 100) * weight
		entry[1] += min(progress[1], 100) * weight
		entry[2] += weight
		entry[3] += 1
	return {
		name: {
			"status": "available",
			"operational_percent": round(values[0] / values[2], 1),
			"financial_percent": round(values[1] / values[2], 1),
			"work_orders": values[3],
		}
		for name, values in weighted.items()
		if values[2] > 0
	}


def _source_operation_weights(operations):
	"""Look up nonzero BOM/Routing progress weights for legacy Work Order rows."""
	bom_names = sorted({row.bom for row in operations if row.bom})
	if not bom_names or not frappe.has_permission("BOM", "read"):
		return {}
	boms = frappe.get_list(
		"BOM", filters={"name": ["in", bom_names]}, fields=["name", "routing"], limit_page_length=0
	)
	bom_routes = {row.name: row.routing for row in boms if row.routing}
	bom_rows = frappe.get_all(
		"BOM Operation",
		filters={"parenttype": "BOM", "parent": ["in", bom_names]},
		fields=["parent", "operation", "sequence_id", "custom_operation_percent", "custom_finance_percent"],
	)
	weights = {
		(row.parent, row.operation, row.sequence_id): (
			flt(row.custom_operation_percent), flt(row.custom_finance_percent)
		)
		for row in bom_rows
	}
	routing_names = sorted(set(bom_routes.values()))
	if not routing_names or not frappe.has_permission("Routing", "read"):
		return {(bom, operation, sequence): value for (bom, operation, sequence), value in weights.items()}
	readable_routes = set(
		frappe.get_list("Routing", filters={"name": ["in", routing_names]}, pluck="name", limit_page_length=0)
	)
	routing_rows = frappe.get_all(
		"BOM Operation",
		filters={"parenttype": "Routing", "parent": ["in", list(readable_routes)]},
		fields=["parent", "operation", "sequence_id", "custom_operation_percent", "custom_finance_percent"],
	) if readable_routes else []
	routing_weights = {
		(route, row.operation, row.sequence_id): (
			flt(row.custom_operation_percent), flt(row.custom_finance_percent)
		)
		for route, row in ((row.parent, row) for row in routing_rows)
	}
	resolved = {}
	for operation in operations:
		key = (operation.bom, operation.operation, operation.sequence_id)
		bom_weight = weights.get(key, (0, 0))
		route_weight = routing_weights.get((bom_routes.get(operation.bom), operation.operation, operation.sequence_id), (0, 0))
		resolved[key] = tuple(bom_weight[index] or route_weight[index] for index in range(2))
	return resolved


@frappe.whitelist(allow_guest=False)
def get_work_order_operation_progress(work_order):
	"""Return planned and finished contributions for one readable Work Order."""
	order = frappe.get_doc("Work Order", work_order)
	order.check_permission("read")
	if not frappe.has_permission("Job Card", "read"):
		frappe.throw(_("You do not have permission to read Job Cards."), frappe.PermissionError)
	operations = frappe.get_all(
		"Work Order Operation",
		filters={"parent": order.name, "parenttype": "Work Order"},
		fields=["name", "operation", "sequence_id", "bom", "custom_operation_percent", "custom_finance_percent"],
	)
	weights_by_bom = _source_operation_weights(operations)
	cards = frappe.get_list(
		"Job Card",
		filters={"work_order": order.name, "docstatus": ["!=", 2], "is_corrective_job_card": 0},
		fields=["name", "work_order", "operation", "operation_id", "status"],
		limit_page_length=0,
	)
	finished_ids = {card.operation_id for card in cards if card.operation_id and card.status == "Completed"}
	finished_keys = {(card.work_order, card.operation) for card in cards if not card.operation_id and card.status == "Completed"}
	rows = []
	for operation in operations:
		fallback = weights_by_bom.get((operation.bom, operation.operation, operation.sequence_id), (0, 0))
		planned_operation = flt(operation.custom_operation_percent) or fallback[0]
		planned_finance = flt(operation.custom_finance_percent) or fallback[1]
		finished = operation.name in finished_ids or (order.name, operation.operation) in finished_keys
		matching_cards = [
			card for card in cards
			if (card.operation_id and card.operation_id == operation.name)
			or (not card.operation_id and card.operation == operation.operation)
		]
		for card in matching_cards:
			rows.append({
				"name": card.name,
				"operation": operation.operation,
				"status": card.status,
				"planned_operational_percent": planned_operation,
				"completed_operational_percent": planned_operation if card.status == "Completed" else 0,
				"planned_financial_percent": planned_finance,
				"completed_financial_percent": planned_finance if card.status == "Completed" else 0,
			})
	return {
		"rows": rows,
		"completed_operational_percent": round(sum(
			(flt(operation.custom_operation_percent) or weights_by_bom.get((operation.bom, operation.operation, operation.sequence_id), (0, 0))[0])
			for operation in operations if operation.name in finished_ids or (order.name, operation.operation) in finished_keys
		), 1),
		"completed_financial_percent": round(sum(
			(flt(operation.custom_finance_percent) or weights_by_bom.get((operation.bom, operation.operation, operation.sequence_id), (0, 0))[1])
			for operation in operations if operation.name in finished_ids or (order.name, operation.operation) in finished_keys
		), 1),
	}


@frappe.whitelist(allow_guest=False)
def get_project_health(projects=None):
	"""Return bounded traffic-light summaries for Project records the caller may read."""
	names = frappe.parse_json(projects) if isinstance(projects, str) else projects
	if (
		not isinstance(names, list)
		or len(names) > MAX_PROJECTS
		or any(not isinstance(name, str) for name in names)
	):
		frappe.throw(_("Provide a list of no more than {0} Project names.").format(MAX_PROJECTS))
	names = list(dict.fromkeys(name for name in names if name))
	if not names:
		return {"projects": {}}

	# get_list applies Project permissions before linked metrics are read.
	project_rows = frappe.get_list(
		"Project",
		filters={"name": ["in", names]},
		fields=["name", "company", "status", "expected_end_date"],
		limit_page_length=MAX_PROJECTS,
	)
	projects_by_name = {row.name: row for row in project_rows}
	projects = [projects_by_name[name] for name in names if name in projects_by_name]
	result = {project.name: _empty_health() for project in projects}
	thresholds = _settings()

	if projects and _can_read_project_costs():
		try:
			for name, value in _cost_summaries(projects).items():
				status = _traffic_light(
					value,
					flt(thresholds["cost_warning_percent"]),
					flt(thresholds["cost_critical_percent"]),
				)
				result[name]["cost"] = {"status": status, "over_budget_percent": round(value, 1)}
		except Exception:
			frappe.log_error(title="Project health cost summary failed", message=frappe.get_traceback())

	if projects and _can_read_project_costs():
		try:
			for name, value in _schedule_summaries(projects).items():
				status = _traffic_light(
					value,
					cint(thresholds["schedule_warning_days"]),
					cint(thresholds["schedule_critical_days"]),
				)
				result[name]["schedule"] = {"status": status, "days_late": value}
		except Exception:
			frappe.log_error(title="Project health schedule summary failed", message=frappe.get_traceback())

	try:
		quality = _quality_counts([project.name for project in projects])
		for name, counts in quality.items():
			total = counts["accepted"] + counts["rejected"] + counts["pending"]
			if not total:
				continue
			if counts["rejected"] >= cint(thresholds["quality_rejected_critical_count"]):
				status = "red"
			elif counts["rejected"] or counts["pending"] >= cint(thresholds["quality_pending_warning_count"]):
				status = "orange"
			else:
				status = "green"
			result[name]["quality"] = {"status": status, **counts}
	except Exception:
		frappe.log_error(title="Project health quality summary failed", message=frappe.get_traceback())

	try:
		for name, progress in operation_progress_summaries(projects).items():
			result[name]["operation_progress"] = progress
	except Exception:
		frappe.log_error(title="Project operation progress summary failed", message=frappe.get_traceback())

	return {"projects": result}
