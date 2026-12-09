"""Read-only queries behind the PreDesign Cost variance reports (PREDESIGN_COST.md).

Four cost layers are compared at Cost Head level for a Project:

1. **PreDesign** - the submitted PreDesign Cost that governs the project (one
   per project, latest amendment wins);
2. **BOM Estimate** - raw-material cost of the active BOMs of the project's
   Work Orders, flattened through ``BOM Explosion Item`` when the BOM has been
   exploded (sub-assemblies are never counted twice);
3. **Committed** - submitted Purchase Order lines (closed orders included,
   cancelled excluded), in company currency (``base_net_amount``);
4. **Actual** - submitted Purchase Invoice lines (returns net off because a
   return carries a negative amount), optionally plus landed cost.

Allocation of a purchase line to a Project follows
``line project -> Work Order project -> Purchase Order project`` (for
invoices: ``line project -> PO line WO project -> PO line project ->
PO header project``). Lines that *are* connected (line/Work Order/PO carries
a link) but resolve to no Project are reported under the special allocation
``Unallocated``; lines with no connection at all belong to no project and are
left out of the project report.

Every statement is parameterised. Rows are grouped in SQL (no N+1 fetches):
at most one query per layer plus a small bounded BFS over BOM links.
"""

import frappe
from frappe import _
from frappe.utils import cint, flt

from erpnext_ui.addsol_sales_costing.doctype.predesign_cost.predesign_cost import (
	get_predesign_settings,
)

# Allocation labels used in the reports.
UNALLOCATED = "Unallocated"
NOT_IN_PREDESIGN = "Unallocated / Not in PreDesign"

# Roles allowed to call the whitelisted helpers in api/predesign.py.
REPORT_ROLES = (
	"Sales Manager",
	"Purchase Manager",
	"Accounts Manager",
	"System Manager",
	"Projects Manager",
)

LAYER_FIELDS = ("predesign_cost", "bom_estimate", "committed_po", "actual_pi")

# Scope value that never matches a real project: querying the layers with it
# returns exactly the "connected but unallocated" lines (used for messages).
UNALLOCATED_SCOPE = "\x00no-such-project"


def default_cost_head():
	"""The fallback Cost Head for items that do not have one."""
	settings = get_predesign_settings()
	return settings.get("default_cost_head") or "Other / Unclassified"


def resolve_company(filters):
	"""Company from the filters, falling back to the user/company default."""
	filters = filters or {}
	company = filters.get("company") or frappe.defaults.get_global_default("company")
	if not company:
		frappe.throw(_("Company is required for the PreDesign Cost Variance report."))
	return company


def resolve_scope_project(filters):
	"""Validated single project the detail report runs against."""
	filters = filters or {}
	project = filters.get("project")
	if not project:
		frappe.throw(_("Select a Project to run the PreDesign Cost Variance report."))
	if not frappe.db.exists("Project", project):
		frappe.throw(_("Project {0} does not exist.").format(frappe.bold(project)))
	return project


# ---------------------------------------------------------------------------
# Layer 1 - PreDesign
# ---------------------------------------------------------------------------
def resolve_predesign_costs(projects):
	"""Map each project to the submitted PreDesign Cost that governs it.

	A project can be reached through ``PreDesign Cost.project`` (written by
	the Shree/Start back-fill) or through the linked Quotation's
	``custom_project`` (older pairs). When several submitted estimates claim
	the same project (an amendment that was never cancelled), the most
	recently created one wins.
	"""
	projects = [p for p in (projects or []) if p]
	if not projects:
		return {}

	params = {"projects": tuple(projects)}
	expr, join = _predesign_project_expr()

	rows = frappe.db.sql(
		f"""
		SELECT pdc.name AS predesign_cost, {expr} AS project
		FROM `tabPreDesign Cost` pdc
		{join}
		WHERE pdc.docstatus = 1 AND {expr} IN %(projects)s
		ORDER BY pdc.creation DESC
		""",
		params,
		as_dict=True,
	)

	resolved = {}
	for row in rows:
		# creation DESC: the newest claim on a project is kept.
		if row.project and row.project not in resolved:
			resolved[row.project] = row.predesign_cost
	return resolved


def get_predesign_rows(projects, default_head, show_item_detail=False):
	"""PreDesign layer rows: (project, cost_head[, description]) -> amount."""
	resolved = resolve_predesign_costs(projects)
	names = list(resolved.values())
	if not names:
		return []

	detail_sql = ""
	group_extra = ""
	if show_item_detail:
		detail_sql = ",\n\t\t\tIFNULL(pi.description, '') AS item_name"
		group_extra = ", item_name"

	expr, join = _predesign_project_expr()
	return frappe.db.sql(
		f"""
		SELECT
			{expr} AS project,
			COALESCE(NULLIF(pi.cost_head, ''), %(default_head)s) AS cost_head,
			SUM(IFNULL(pi.amount, 0)) AS amount
			{detail_sql}
		FROM `tabPreDesign Cost Item` pi
		JOIN `tabPreDesign Cost` pdc ON pdc.name = pi.parent AND pdc.docstatus = 1
		{join}
		WHERE pi.parent IN %(names)s
		GROUP BY project, cost_head{group_extra}
		""",
		{"default_head": default_head, "names": tuple(names)},
		as_dict=True,
	)


def _predesign_project_expr():
	"""(SQL expression, join) resolving a PreDesign Cost to its Project."""
	if frappe.get_meta("Quotation").has_field("custom_project"):
		return (
			"COALESCE(NULLIF(pdc.project, ''), NULLIF(q.custom_project, ''))",
			"LEFT JOIN `tabQuotation` q ON q.name = pdc.quotation",
		)
	return "NULLIF(pdc.project, '')", ""


# ---------------------------------------------------------------------------
# Layer 2 - BOM estimate
# ---------------------------------------------------------------------------
def _scope_work_orders(company, projects, work_order=None):
	"""Submitted Work Orders of the scope; the work_order filter pins one."""
	if work_order:
		rows = frappe.get_all(
			"Work Order",
			filters={"name": work_order, "docstatus": 1, "company": company},
			fields=["name", "bom_no", "qty", "project"],
		)
		if not rows:
			frappe.throw(_("Work Order {0} is not submitted or not in company {1}.").format(
				frappe.bold(work_order), frappe.bold(company)
			))
		work_order_doc = rows[0]
		if work_order_doc.project and projects and work_order_doc.project != projects[0]:
			frappe.throw(
				_("{0} belongs to Project {1}, not {2}.").format(
					frappe.bold(work_order), frappe.bold(work_order_doc.project), frappe.bold(projects[0])
				)
			)
		return rows

	return frappe.get_all(
		"Work Order",
		filters={"docstatus": 1, "company": company, "project": ("in", tuple(projects))},
		fields=["name", "bom_no", "qty", "project"],
		order_by="name",
	)


def _bom_child_map(start_boms):
	"""parent BOM -> child BOMs, walked breadth-first from ``start_boms``.

	Edges come only from submitted BOM Item rows of submitted parents, so the
	map stays as small as the reachable sub-tree (a handful of queries).
	"""
	child_map = {}
	frontier = [name for name in dict.fromkeys(start_boms) if name]
	seen = set(frontier)
	while frontier:
		rows = frappe.db.sql(
			"""
			SELECT DISTINCT bi.parent, bi.bom_no
			FROM `tabBOM Item` bi
			JOIN `tabBOM` b ON b.name = bi.parent AND b.docstatus = 1
			WHERE bi.parenttype = 'BOM' AND bi.docstatus = 1
				AND IFNULL(bi.bom_no, '') != '' AND bi.parent IN %(parents)s
			""",
			{"parents": tuple(frontier)},
			as_dict=True,
		)
		frontier = []
		for row in rows:
			child_map.setdefault(row.parent, set()).add(row.bom_no)
			if row.bom_no not in seen:
				seen.add(row.bom_no)
				frontier.append(row.bom_no)
	return child_map


def _reachable(child_map, start):
	out = set()
	stack = [start]
	while stack:
		for child in child_map.get(stack.pop(), ()):
			if child not in out:
				out.add(child)
				stack.append(child)
	return out


def _bom_context(company, projects, work_orders):
	"""The (bom_no, work_order, project, multiplier) rows the BOM layer sums.

	* every kept Work Order contributes its BOM scaled by the WO quantity;
	* project-level BOMs (active, submitted, project in scope) contribute
	  their own totals, unless they are already covered by a Work Order's
	  explosion - a sub-assembly BOM is skipped when its parent's flat items
	  already contain its raw materials, and a BOM that *contains* a counted
	  Work Order's BOM is skipped so nothing is counted twice.
	"""
	wo_boms = [wo.bom_no for wo in work_orders if wo.bom_no]
	candidates = frappe.get_all(
		"BOM",
		filters={
			"docstatus": 1,
			"is_active": 1,
			"company": company,
			"project": ("in", tuple(projects)),
		},
		fields=["name", "project"],
		order_by="name",
	)

	child_map = _bom_child_map(wo_boms + [bom.name for bom in candidates])

	descendants_of_wos = set()
	for bom_no in wo_boms:
		descendants_of_wos |= _reachable(child_map, bom_no)

	kept_work_orders = [wo for wo in work_orders if wo.bom_no and wo.bom_no not in descendants_of_wos]
	roots = {wo.bom_no for wo in kept_work_orders}

	kept_boms = [
		bom
		for bom in candidates
		if bom.name not in roots and bom.name not in descendants_of_wos
	]
	# A candidate that contains a counted Work Order's BOM would repeat the
	# Work Order's materials through its own explosion.
	kept_boms = [bom for bom in kept_boms if not (_reachable(child_map, bom.name) & roots)]
	# ... and candidates below another kept candidate are covered by it.
	kept_names = {bom.name for bom in kept_boms}
	for bom in kept_boms:
		if _reachable(child_map, bom.name) & (kept_names - {bom.name}):
			kept_names.discard(bom.name)
	kept_boms = [bom for bom in kept_boms if bom.name in kept_names]

	context = [
		(wo.bom_no, wo.name, wo.project, flt(wo.qty) or 1.0) for wo in kept_work_orders
	]
	context += [(bom.name, None, bom.project, 1.0) for bom in kept_boms]
	return context


def get_bom_rows(company, projects, default_head, work_order=None, show_item_detail=False):
	"""BOM layer rows: (project, cost_head[, item]) -> scaled raw-material cost."""
	projects = [p for p in (projects or []) if p]
	if not projects:
		return []

	work_orders = _scope_work_orders(company, projects, work_order)
	context = _bom_context(company, projects, work_orders)
	if not context:
		return []

	group_extra = ""
	if show_item_detail:
		group_extra = ", item_code, item_name"

	# Two branches per BOM: its flat explosion when it has one, otherwise the
	# direct item rows. Never both - that is what keeps sub-assemblies from
	# being counted twice.
	exploded_branch = f"""
		SELECT
			ctx.project AS project,
			COALESCE(NULLIF(i.cost_head, ''), %(default_head)s) AS cost_head,
			IFNULL(ei.item_code, '') AS item_code,
			IFNULL(ei.item_name, '') AS item_name,
			SUM((IFNULL(ei.amount, 0) / COALESCE(NULLIF(bom.quantity, 0), 1)) * ctx.multiplier) AS amount
		FROM ({_ctx_sql(context)}) ctx
		JOIN `tabBOM` bom ON bom.name = ctx.bom_no
		JOIN `tabBOM Explosion Item` ei ON ei.parent = bom.name
		LEFT JOIN `tabItem` i ON i.item_code = ei.item_code
		GROUP BY project, cost_head, item_code, item_name
	"""
	items_branch = f"""
		SELECT
			ctx.project AS project,
			COALESCE(NULLIF(i.cost_head, ''), %(default_head)s) AS cost_head,
			IFNULL(bi.item_code, '') AS item_code,
			IFNULL(bi.item_name, '') AS item_name,
			SUM((IFNULL(bi.base_amount, 0) / COALESCE(NULLIF(bom.quantity, 0), 1)) * ctx.multiplier) AS amount
		FROM ({_ctx_sql(context)}) ctx
		JOIN `tabBOM` bom ON bom.name = ctx.bom_no
		JOIN `tabBOM Item` bi ON bi.parent = bom.name AND bi.parenttype = 'BOM'
		LEFT JOIN `tabItem` i ON i.item_code = bi.item_code
		WHERE NOT EXISTS (SELECT 1 FROM `tabBOM Explosion Item` e WHERE e.parent = bom.name)
		GROUP BY project, cost_head, item_code, item_name
	"""

	sql = f"""
		SELECT project, cost_head{group_extra}, SUM(amount) AS amount
		FROM (
			{exploded_branch}
			UNION ALL
			{items_branch}
		) layers
		GROUP BY project, cost_head{group_extra}
	"""
	params = {"default_head": default_head}
	params.update(_ctx_params(context))
	return frappe.db.sql(sql, params, as_dict=True)


def _ctx_sql(context):
	"""Parameterised UNION ALL of the BOM context rows (one placeholder each)."""
	parts = []
	for index in range(len(context)):
		parts.append(
			f"SELECT %(ctx_bom_{index})s AS bom_no, %(ctx_wo_{index})s AS work_order, "
			f" %(ctx_project_{index})s AS project, %(ctx_multiplier_{index})s AS multiplier"
		)
	return " UNION ALL ".join(parts)


def _ctx_params(context):
	params = {}
	for index, (bom_no, work_order, project, multiplier) in enumerate(context):
		params[f"ctx_bom_{index}"] = bom_no
		params[f"ctx_wo_{index}"] = work_order
		params[f"ctx_project_{index}"] = project
		params[f"ctx_multiplier_{index}"] = multiplier
	return params


# ---------------------------------------------------------------------------
# Layer 3 - Committed (Purchase Orders)
# ---------------------------------------------------------------------------
def get_committed_rows(company, projects, default_head, work_order=None, show_item_detail=False):
	"""Committed layer: submitted Purchase Order lines allocated to a project."""
	projects = [p for p in (projects or []) if p]
	if not projects:
		return []

	group_extra = ""
	if show_item_detail:
		group_extra = ", item_code, item_name"

	work_order_field = frappe.get_meta("Purchase Order Item").has_field("custom_work_order")
	if work_order and not work_order_field:
		frappe.throw(_("Work Order filtering requires the DeVoltrans traceability field."))
	wo_value = "poi.custom_work_order" if work_order_field else "''"
	wo_clause = f"AND IFNULL({wo_value}, '') = %(work_order)s" if work_order else ""
	wo_join = f"LEFT JOIN `tabWork Order` wo ON wo.name = {wo_value}"

	return frappe.db.sql(
		f"""
		SELECT resolved_project AS project, cost_head{group_extra}, SUM(amount) AS amount
		FROM (
			SELECT
				COALESCE(
					NULLIF(poi.project, ''), NULLIF(wo.project, ''), NULLIF(po.project, '')
				) AS resolved_project,
				CASE WHEN IFNULL(poi.project, '') != '' OR IFNULL({wo_value}, '') != ''
						OR IFNULL(po.project, '') != ''
					THEN 1 ELSE 0 END AS connected,
				COALESCE(NULLIF(i.cost_head, ''), %(default_head)s) AS cost_head,
				IFNULL(poi.item_code, '') AS item_code,
				IFNULL(poi.item_name, '') AS item_name,
				IFNULL(poi.base_net_amount, 0) AS amount
			FROM `tabPurchase Order Item` poi
			JOIN `tabPurchase Order` po ON po.name = poi.parent AND po.docstatus = 1
			{wo_join}
			LEFT JOIN `tabItem` i ON i.item_code = poi.item_code
			WHERE po.company = %(company)s {wo_clause}
		) po_lines
		WHERE (resolved_project IS NOT NULL AND resolved_project IN %(projects)s)
			OR (resolved_project IS NULL AND connected = 1)
		GROUP BY project, cost_head{group_extra}
		""",
		{
			"company": company,
			"default_head": default_head,
			"projects": tuple(projects),
			"work_order": work_order,
		},
		as_dict=True,
	)


# ---------------------------------------------------------------------------
# Layer 4 - Actual (Purchase Invoices)
# ---------------------------------------------------------------------------
def get_actual_rows(
	company, projects, default_head, work_order=None, show_item_detail=False, include_landed_cost=False
):
	"""Actual layer: submitted Purchase Invoice lines, returns net off.

	``include_landed_cost`` adds the landed cost recorded on the linked
	Purchase Receipt line (``landed_cost_voucher_amount``, company currency).
	"""
	projects = [p for p in (projects or []) if p]
	if not projects:
		return []

	group_extra = ""
	if show_item_detail:
		group_extra = ", item_code, item_name"

	work_order_field = frappe.get_meta("Purchase Order Item").has_field("custom_work_order")
	if work_order and not work_order_field:
		frappe.throw(_("Work Order filtering requires the DeVoltrans traceability field."))
	wo_value = "poi.custom_work_order" if work_order_field else "''"
	wo_clause = f"AND IFNULL({wo_value}, '') = %(work_order)s" if work_order else ""
	wo_join = f"LEFT JOIN `tabWork Order` wo ON wo.name = {wo_value}"
	landed = (
		"IFNULL(pri.landed_cost_voucher_amount, 0)" if include_landed_cost else "0"
	)

	return frappe.db.sql(
		f"""
		SELECT resolved_project AS project, cost_head{group_extra}, SUM(amount) AS amount
		FROM (
			SELECT
				COALESCE(
					NULLIF(pii.project, ''), NULLIF(wo.project, ''),
					NULLIF(poi.project, ''), NULLIF(po.project, '')
				) AS resolved_project,
				CASE WHEN IFNULL(pii.project, '') != '' OR IFNULL(pii.po_detail, '') != ''
					THEN 1 ELSE 0 END AS connected,
				COALESCE(NULLIF(i.cost_head, ''), %(default_head)s) AS cost_head,
				IFNULL(pii.item_code, '') AS item_code,
				IFNULL(pii.item_name, '') AS item_name,
				IFNULL(pii.base_net_amount, 0) + {landed} AS amount
			FROM `tabPurchase Invoice Item` pii
			JOIN `tabPurchase Invoice` pi ON pi.name = pii.parent AND pi.docstatus = 1
			LEFT JOIN `tabPurchase Order Item` poi ON poi.name = pii.po_detail
			LEFT JOIN `tabPurchase Order` po ON po.name = poi.parent
			{wo_join}
			LEFT JOIN `tabPurchase Receipt Item` pri ON pri.name = pii.pr_detail
			LEFT JOIN `tabItem` i ON i.item_code = pii.item_code
			WHERE pi.company = %(company)s {wo_clause}
		) pi_lines
		WHERE (resolved_project IS NOT NULL AND resolved_project IN %(projects)s)
			OR (resolved_project IS NULL AND connected = 1)
		GROUP BY project, cost_head{group_extra}
		""",
		{
			"company": company,
			"default_head": default_head,
			"projects": tuple(projects),
			"work_order": work_order,
		},
		as_dict=True,
	)


# ---------------------------------------------------------------------------
# Merge - the detail report rows
# ---------------------------------------------------------------------------
def get_variance_rows(filters):
	"""The rows of ``PreDesign Cost Variance`` (one row per Cost Head bucket).

	Grouping key: ``(cost_head, allocation[, item_code, item_name])``. The
	allocation column is where the two special row types come from:

	* ``Unallocated`` - purchase lines that are connected but resolve to no
	  project (e.g. a Work Order link whose Work Order has no project);
	* ``Unallocated / Not in PreDesign`` - Cost Heads with spend but no
	  PreDesign line (the default head is exempt - it is the catch-all
	  bucket, flagging it would drown the report).
	"""
	filters = frappe._dict(filters or {})
	company = resolve_company(filters)
	project = resolve_scope_project(filters)
	work_order = filters.get("work_order")
	if work_order and not frappe.db.exists("Work Order", work_order):
		frappe.throw(_("Work Order {0} does not exist.").format(frappe.bold(work_order)))

	show_item_detail = cint(filters.get("show_item_detail"))
	include_landed_cost = cint(filters.get("include_landed_cost"))
	default_head = default_cost_head()

	pd_rows = get_predesign_rows([project], default_head, bool(show_item_detail))
	bom_rows = get_bom_rows(
		company, [project], default_head, work_order, bool(show_item_detail)
	)
	committed_rows = get_committed_rows(
		company, [project], default_head, work_order, bool(show_item_detail)
	)
	actual_rows = get_actual_rows(
		company,
		[project],
		default_head,
		work_order,
		bool(show_item_detail),
		bool(include_landed_cost),
	)

	cost_heads = {
		row.name: row
		for row in frappe.get_all(
			"Cost Head", fields=["name", "line_type", "sort_order", "parent_cost_head"]
		)
	}
	pd_heads = {row.cost_head for row in pd_rows}

	buckets = {}

	def bucket(cost_head, allocation, item_code="", item_name=""):
		key = (cost_head, allocation, item_code, item_name)
		if key not in buckets:
			buckets[key] = dict.fromkeys(LAYER_FIELDS, 0.0)
		return buckets[key]

	for row in pd_rows:
		# PreDesign has no item dimension; its description shows as the
		# "item" when the item detail is on.
		bucket(row.cost_head, row.project, "", row.get("item_name") or "")[
			"predesign_cost"
		] += flt(row.amount)

	def allocation_for(row_project, cost_head):
		if not row_project:
			return UNALLOCATED
		if cost_head not in pd_heads and cost_head != default_head:
			return NOT_IN_PREDESIGN
		return project

	for rows, field in (
		(bom_rows, "bom_estimate"),
		(committed_rows, "committed_po"),
		(actual_rows, "actual_pi"),
	):
		for row in rows:
			if row.project and row.project != project:
				continue  # defensive: the SQL already scopes by project
			bucket(
				row.cost_head,
				allocation_for(row.project, row.cost_head),
				row.get("item_code") or "",
				row.get("item_name") or "",
			)[field] += flt(row.amount)

	rows_out = [
		_build_variance_row(cost_head, allocation, item_code, item_name, amounts, cost_heads, project)
		for (cost_head, allocation, item_code, item_name), amounts in buckets.items()
	]

	cost_head_filter = filters.get("cost_head")
	if cost_head_filter:
		selected = _heads_under(cost_heads, cost_head_filter)
		rows_out = [row for row in rows_out if row["cost_head"] in selected]

	rows_out.sort(key=lambda row: _sort_key(row, cost_heads, project))
	if rows_out:
		rows_out.append(_total_row(rows_out, project))
	return rows_out


def _build_variance_row(cost_head, allocation, item_code, item_name, amounts, cost_heads, project):
	head = cost_heads.get(cost_head)
	predesign = amounts["predesign_cost"]
	variance_committed = amounts["committed_po"] - predesign
	variance_actual = amounts["actual_pi"] - predesign
	return {
		"cost_head": cost_head,
		"line_type": head.line_type if head else "",
		"allocation": allocation,
		"project": None if allocation == UNALLOCATED else project,
		"item_code": item_code,
		"item_name": item_name,
		"currency": frappe.defaults.get_global_default("currency"),
		"predesign_cost": flt(predesign, 2),
		"bom_estimate": flt(amounts["bom_estimate"], 2),
		"committed_po": flt(amounts["committed_po"], 2),
		"actual_pi": flt(amounts["actual_pi"], 2),
		"variance_committed": flt(variance_committed, 2),
		"variance_committed_percent": _percent(variance_committed, predesign),
		"variance_actual": flt(variance_actual, 2),
		"variance_actual_percent": _percent(variance_actual, predesign),
		"bom_priced_percent": _percent(amounts["bom_estimate"], predesign),
	}


def _percent(value, base):
	if not base:
		return None
	return flt((flt(value) / flt(base)) * 100, 2)


def _heads_under(cost_heads, cost_head):
	"""The filter head plus everything below it in the Cost Head tree."""
	selected = {cost_head}
	changed = True
	while changed:
		changed = False
		for name, head in cost_heads.items():
			if name not in selected and head.parent_cost_head in selected:
				selected.add(name)
				changed = True
	return selected


def _sort_key(row, cost_heads, project):
	if row["allocation"] == UNALLOCATED:
		bucket_order = 2
	elif row["allocation"] == NOT_IN_PREDESIGN:
		bucket_order = 1
	else:
		bucket_order = 0
	head = cost_heads.get(row["cost_head"])
	sort_order = int(head.sort_order or 9999) if head else 9999
	return (bucket_order, sort_order, row["cost_head"], row["item_code"], row["item_name"])


def _total_row(rows, project):
	total = {
		"cost_head": _("Total"),
		"line_type": "",
		"allocation": "",
		"project": project,
		"item_code": "",
		"item_name": "",
		"is_total": 1,
	}
	for field in (
		"predesign_cost",
		"bom_estimate",
		"committed_po",
		"actual_pi",
		"variance_committed",
		"variance_actual",
	):
		total[field] = flt(sum(flt(row.get(field)) for row in rows), 2)
	total["currency"] = frappe.defaults.get_global_default("currency")
	total["variance_committed_percent"] = _percent(
		total["variance_committed"], total["predesign_cost"]
	)
	total["variance_actual_percent"] = _percent(total["variance_actual"], total["predesign_cost"])
	total["bom_priced_percent"] = _percent(total["bom_estimate"], total["predesign_cost"])
	return total


# ---------------------------------------------------------------------------
# Summary report (per Sales Order)
# ---------------------------------------------------------------------------
def get_summary_rows(filters):
	"""The rows of ``PreDesign Cost Variance Summary``: one row per Sales Order."""
	filters = frappe._dict(filters or {})
	company = resolve_company(filters)

	so_filters = {"docstatus": 1, "company": company}
	if filters.get("customer"):
		so_filters["customer"] = filters.get("customer")
	if filters.get("from_date") and filters.get("to_date"):
		so_filters["transaction_date"] = ("between", [filters.get("from_date"), filters.get("to_date")])
	elif filters.get("from_date"):
		so_filters["transaction_date"] = (">=", filters.get("from_date"))
	elif filters.get("to_date"):
		so_filters["transaction_date"] = ("<=", filters.get("to_date"))

	sales_orders = frappe.get_all(
		"Sales Order",
		filters=so_filters,
		fields=["name", "transaction_date", "customer", "project"],
		order_by="transaction_date DESC, name",
	)
	projects = sorted({row.project for row in sales_orders if row.project})
	default_head = default_cost_head()

	per_project = {project: dict.fromkeys(LAYER_FIELDS, 0.0) for project in projects}
	for rows, field in (
		(get_predesign_rows(projects, default_head, False), "predesign_cost"),
		(get_bom_rows(company, projects, default_head, None, False), "bom_estimate"),
		(get_committed_rows(company, projects, default_head, None, False), "committed_po"),
		(get_actual_rows(company, projects, default_head, None, False, False), "actual_pi"),
	):
		for row in rows:
			if row.project in per_project:
				per_project[row.project][field] += flt(row.amount)

	rows_out = []
	for sales_order in sales_orders:
		totals = per_project.get(sales_order.project) if sales_order.project else None
		if totals is None:
			totals = dict.fromkeys(LAYER_FIELDS, 0.0)
		variance_committed = totals["committed_po"] - totals["predesign_cost"]
		variance_actual = totals["actual_pi"] - totals["predesign_cost"]
		rows_out.append(
			{
				"sales_order": sales_order.name,
				"transaction_date": sales_order.transaction_date,
				"customer": sales_order.customer,
				"project": sales_order.project,
				"currency": frappe.defaults.get_global_default("currency"),
				"predesign_cost": flt(totals["predesign_cost"], 2),
				"bom_estimate": flt(totals["bom_estimate"], 2),
				"committed_po": flt(totals["committed_po"], 2),
				"actual_pi": flt(totals["actual_pi"], 2),
				"variance_committed": flt(variance_committed, 2),
				"variance_committed_percent": _percent(variance_committed, totals["predesign_cost"]),
				"variance_actual": flt(variance_actual, 2),
				"variance_actual_percent": _percent(variance_actual, totals["predesign_cost"]),
			}
		)

	if rows_out:
		total = {
			"sales_order": _("Total"),
			"is_total": 1,
			"currency": frappe.defaults.get_global_default("currency"),
		}
		for field in (
			"predesign_cost",
			"bom_estimate",
			"committed_po",
			"actual_pi",
			"variance_committed",
			"variance_actual",
		):
			total[field] = flt(sum(flt(row.get(field)) for row in rows_out), 2)
		total["variance_committed_percent"] = _percent(
			total["variance_committed"], total["predesign_cost"]
		)
		total["variance_actual_percent"] = _percent(
			total["variance_actual"], total["predesign_cost"]
		)
		rows_out.append(total)
	return rows_out


def summary_unallocated_amount(company, default_head):
	"""(amount, count) of committed lines that resolve to no project.

	Used for the summary report's message: those lines belong to no project,
	so the per-Sales-Order summary cannot show them.
	"""
	rows = get_committed_rows(company, [UNALLOCATED_SCOPE], default_head, None, False)
	unallocated = [row for row in rows if not row.project]
	return flt(sum(flt(row.amount) for row in unallocated)), len(unallocated)


# ---------------------------------------------------------------------------
# Items without Cost Head
# ---------------------------------------------------------------------------
def get_items_without_cost_head(filters):
	"""Item rows with no Cost Head, for the housekeeping report."""
	if not frappe.get_meta("Item").has_field("cost_head"):
		return []

	filters = frappe._dict(filters or {})
	conditions = ["(IFNULL(i.cost_head, '') = '')"]
	params = {}

	if filters.get("item_group"):
		conditions.append("i.item_group = %(item_group)s")
		params["item_group"] = filters.get("item_group")
	if filters.get("item_code"):
		conditions.append("i.item_code LIKE %(item_code)s")
		params["item_code"] = f"%{filters.get('item_code')}%"
	if not cint(filters.get("include_disabled")):
		conditions.append("IFNULL(i.disabled, 0) = 0")

	limit = int(filters.get("limit") or 1000)
	params["limit"] = limit

	return frappe.db.sql(
		f"""
		SELECT i.item_code, i.item_name, i.item_group, IFNULL(i.disabled, 0) AS disabled,
			i.creation, i.modified
		FROM `tabItem` i
		WHERE {' AND '.join(conditions)}
		ORDER BY i.item_group, i.item_code
		LIMIT %(limit)s
		""",
		params,
		as_dict=True,
	)


# ---------------------------------------------------------------------------
# Columns, chart and message
# ---------------------------------------------------------------------------
def currency_column(fieldname, label, width=130):
	return {
		"fieldname": fieldname,
		"label": label,
		"fieldtype": "Currency",
		"options": "currency",
		"width": width,
	}


def percent_column(fieldname, label, width=110):
	return {"fieldname": fieldname, "label": label, "fieldtype": "Percent", "width": width}


def get_variance_columns(show_item_detail=False):
	columns = [
		{"fieldname": "cost_head", "label": _("Cost Head"), "fieldtype": "Data", "width": 200},
		{"fieldname": "line_type", "label": _("Line Type"), "fieldtype": "Data", "width": 90},
		{"fieldname": "allocation", "label": _("Allocation"), "fieldtype": "Data", "width": 210},
	]
	if show_item_detail:
		columns.append(
			{"fieldname": "item_code", "label": _("Item"), "fieldtype": "Data", "width": 150}
		)
		columns.append(
			{"fieldname": "item_name", "label": _("Item Name"), "fieldtype": "Data", "width": 190}
		)
	columns += [
		currency_column("predesign_cost", _("PreDesign Cost")),
		currency_column("bom_estimate", _("BOM Estimate")),
		currency_column("committed_po", _("Committed PO")),
		currency_column("actual_pi", _("Actual PI")),
		currency_column("variance_committed", _("Variance (Committed)"), 140),
		percent_column("variance_committed_percent", _("Variance % (Committed)")),
		currency_column("variance_actual", _("Variance (Actual)"), 140),
		percent_column("variance_actual_percent", _("Variance % (Actual)")),
		percent_column("bom_priced_percent", _("BOM Priced %")),
	]
	return columns


def get_summary_columns():
	return [
		{"fieldname": "sales_order", "label": _("Sales Order"), "fieldtype": "Data", "width": 160},
		{
			"fieldname": "transaction_date",
			"label": _("SO Date"),
			"fieldtype": "Date",
			"width": 100,
		},
		{
			"fieldname": "customer",
			"label": _("Customer"),
			"fieldtype": "Link",
			"options": "Customer",
			"width": 160,
		},
		{
			"fieldname": "project",
			"label": _("Project"),
			"fieldtype": "Link",
			"options": "Project",
			"width": 140,
		},
		currency_column("predesign_cost", _("PreDesign Cost")),
		currency_column("bom_estimate", _("BOM Estimate")),
		currency_column("committed_po", _("Committed PO")),
		currency_column("actual_pi", _("Actual PI")),
		currency_column("variance_committed", _("Variance (Committed)"), 140),
		percent_column("variance_committed_percent", _("Variance % (Committed)")),
		currency_column("variance_actual", _("Variance (Actual)"), 140),
		percent_column("variance_actual_percent", _("Variance % (Actual)")),
	]


def get_items_without_cost_head_columns():
	return [
		{"fieldname": "item_code", "label": _("Item"), "fieldtype": "Data", "width": 160},
		{"fieldname": "item_name", "label": _("Item Name"), "fieldtype": "Data", "width": 220},
		{
			"fieldname": "item_group",
			"label": _("Item Group"),
			"fieldtype": "Link",
			"options": "Item Group",
			"width": 160,
		},
		{"fieldname": "disabled", "label": _("Disabled"), "fieldtype": "Check", "width": 70},
		{"fieldname": "creation", "label": _("Created"), "fieldtype": "Date", "width": 100},
	]


def get_variance_chart(rows):
	"""Bar chart of the four layers for the top 10 Cost Heads by estimate."""
	by_head = {}
	for row in rows:
		if row.get("is_total"):
			continue
		totals = by_head.setdefault(row["cost_head"], dict.fromkeys(LAYER_FIELDS, 0.0))
		for field in LAYER_FIELDS:
			totals[field] += flt(row.get(field))

	if not by_head:
		return None

	top = sorted(
		by_head.items(),
		key=lambda item: (-item[1]["predesign_cost"], -item[1]["committed_po"], item[0]),
	)[:10]
	labels = [name for name, _values in top]
	return {
		"type": "bar",
		"data": {
			"labels": labels,
			"datasets": [
				{"name": _("PreDesign Cost"), "values": [v["predesign_cost"] for _n, v in top]},
				{"name": _("BOM Estimate"), "values": [v["bom_estimate"] for _n, v in top]},
				{"name": _("Committed PO"), "values": [v["committed_po"] for _n, v in top]},
				{"name": _("Actual PI"), "values": [v["actual_pi"] for _n, v in top]},
			],
		},
	}


def build_variance_message(filters, rows):
	"""Plain-language caveats for the detail report header."""
	filters = frappe._dict(filters or {})
	parts = []

	if not any(flt(row.get("predesign_cost")) for row in rows):
		parts.append(
			_(
				"No PreDesign amount is visible for {0}: either no submitted PreDesign Cost "
				"is linked to this Project, or the Cost Head filter excludes it."
			).format(frappe.bold(filters.get("project") or ""))
		)

	unallocated = [row for row in rows if row.get("allocation") == UNALLOCATED]
	if unallocated:
		parts.append(
			_(
				"{0} rows are Unallocated: their purchase lines are connected (Work Order / "
				"document link) but no Project could be resolved. Unallocated rows appear in "
				"every project view because they belong to no project."
			).format(len(unallocated))
		)

	not_in_predesign = [row for row in rows if row.get("allocation") == NOT_IN_PREDESIGN]
	if not_in_predesign:
		parts.append(
			_(
				"{0} rows carry spend in Cost Heads that the PreDesign Cost does not budget "
				"(flagged 'Unallocated / Not in PreDesign')."
			).format(len(not_in_predesign))
		)

	if cint(filters.get("include_landed_cost")):
		parts.append(
			_("Actual PI includes landed cost from the linked Purchase Receipt lines.")
		)
	if cint(filters.get("show_item_detail")):
		parts.append(
			_(
				"Item detail: PreDesign lines have no item dimension and are shown on their own "
				"row per Cost Head; compare budget vs actual on the summary view "
				"(Show Item Detail off)."
			)
		)
	return " ".join(parts) if parts else None
