"""Permission-aware project dashboard projections."""

import frappe
from frappe.utils import strip_html_tags

from erpnext_ui.project_health import operation_progress_summaries

KINDS = {
	"plans": ("Production Plan", None),
	"orders": ("Work Order", None),
	"boms": ("BOM", None),
	"requests": ("Material Request", "Material Request Item"),
	"purchase_orders": ("Purchase Order", "Purchase Order Item"),
	"receipts": ("Purchase Receipt", "Purchase Receipt Item"),
	"stock": ("Stock Entry", "Stock Entry Detail"),
}

PLANNING_KINDS = {
	"predesignCost": ("PreDesign Cost", None),
	"operationSchedulePlan": ("Operation Schedule Plan", None),
}
DASHBOARD_KINDS = KINDS | PLANNING_KINDS


def _project(project):
	doc = frappe.get_doc("Project", project)
	doc.check_permission("read")
	return doc


def _rows(project, company, kind):
	doctype, childtype = DASHBOARD_KINDS[kind]
	if not frappe.has_permission(doctype, "read"):
		return None
	meta = frappe.get_meta(doctype)
	# The Planning tiles open the existing lists, which scope by Project
	# and include every document status, including cancelled plans.
	filters = {} if kind in PLANNING_KINDS else {"docstatus": ["!=", 2]}
	if kind not in PLANNING_KINDS and meta.has_field("company"):
		filters["company"] = company
	if not childtype:
		filters["project"] = project
	else:
		candidates = set()
		if frappe.get_meta(childtype).has_field("project"):
			candidates.update(frappe.get_all(childtype, filters={"project": project, "parenttype": doctype}, pluck="parent", distinct=True, limit_page_length=0))
		if meta.has_field("project"):
			candidates.update(frappe.get_list(doctype, filters={**filters, "project": project}, pluck="name", limit_page_length=0))
		if not candidates:
			return []
		filters["name"] = ["in", list(candidates)]
	parents = frappe.get_list(doctype, filters=filters, fields=["name"], order_by="modified desc", limit_page_length=0)
	rows = []
	for parent in parents:
		if not frappe.has_permission(doctype, "read", doc=parent.name):
			continue
		doc = frappe.get_doc(doctype, parent.name)
		doc.check_permission("read")
		items = []
		if childtype:
			# Child rows may refer to different projects in one document. Explicit
			# row links win; blank rows inherit the parent project if present.
			for item in doc.get("items") or []:
				if (item.get("project") or doc.get("project")) != project:
					continue
				items.append({"item_code": item.get("item_code"), "item_name": item.get("item_name"),
					"description": strip_html_tags(item.get("description") or "").strip(),
					"qty": item.get("qty"), "uom": item.get("uom") or item.get("stock_uom"),
					"received_qty": item.get("received_qty"), "ordered_qty": item.get("ordered_qty")})
			if not items:
				continue
		if kind == "plans":
			for item in doc.get("po_items") or []:
				if item.get("project") and item.get("project") != project:
					continue
				items.append({"item_code": item.get("item_code"), "item_name": item.get("item_name"),
					"description": strip_html_tags(item.get("description") or "").strip(),
					"qty": item.get("planned_qty"), "uom": item.get("stock_uom")})
		elif kind in ("orders", "boms"):
			items.append({"item_code": doc.get("production_item") if kind == "orders" else doc.get("item"), "item_name": doc.get("item_name"),
				"description": strip_html_tags(doc.get("description") or "").strip(),
				"qty": doc.get("qty") if kind == "orders" else doc.get("quantity"),
				"uom": doc.get("stock_uom") if kind == "orders" else doc.get("uom")})
		context = {}
		if kind == "requests":
			for field, dt, name in (("work_order", "Work Order", doc.get("custom_store_work_order") or doc.get("work_order")),
				("job_card", "Job Card", doc.get("custom_store_job_card") or doc.get("job_card"))):
				if name and frappe.has_permission(dt, "read", doc=name) and frappe.db.get_value(dt, name, "project") == project:
					context[field] = name
		rows.append({"name": doc.name, "status": doc.get("status"), "docstatus": doc.docstatus, "context": context,
			"type": doc.get("material_request_type") or doc.get("stock_entry_type") or doc.get("purpose"),
			"date": doc.get("transaction_date") or doc.get("posting_date") or doc.get("planned_start_date"),
			"supplier": doc.get("supplier"), "item": doc.get("item") if kind == "boms" else doc.get("production_item") or doc.get("item"),
			"items": items})
	return rows


@frappe.whitelist()
def dashboard(project):
	p = _project(project)
	mode = frappe.db.get_value("UI Manufacturing Planning Settings", {"company": p.company}, "planning_mode") or "BOM-based"
	statistics = {}
	for kind, (doctype, _) in DASHBOARD_KINDS.items():
		if kind == "boms" and mode == "Direct planning":
			continue
		# Separate permission per type; an inaccessible type is never counted.
		if not frappe.has_permission(doctype, "read"):
			continue
		rows = _rows(project, p.company, kind)
		statuses = {}
		for row in rows:
			status = {0: "Draft", 2: "Cancelled"}.get(int(row["docstatus"] or 0)) or row["status"] or "Submitted"
			statuses[status] = statuses.get(status, 0) + 1
		statistics[kind] = {"total": len(rows), "statuses": statuses,
			"can_create": bool(frappe.has_permission(doctype, "create"))}
	operation_progress = operation_progress_summaries([p]).get(p.name)
	return {"project": {"name": p.name, "project_name": p.project_name, "company": p.company,
		"status": p.status, "is_active": p.is_active, "percent_complete": p.percent_complete,
		"expected_end_date": p.expected_end_date, "operation_progress": operation_progress}, "statistics": statistics}


@frappe.whitelist()
def documents(project, kind, search="", status="", request_type="", start=0, limit=20):
	if kind not in KINDS:
		frappe.throw("Invalid project document type.")
	p = _project(project)
	rows = _rows(project, p.company, kind)
	if rows is None:
		frappe.throw("You do not have permission to view these documents.", frappe.PermissionError)
	term = (search or "").strip().lower()
	rows = [row for row in rows if (not request_type or row["type"] == request_type)
		and (not term or term in " ".join(str(value or "") for value in (row["name"], row["supplier"], row["item"], row["type"], *(value for item in row["items"] for value in (item.get("item_code"), item.get("item_name"), item.get("description"))))).lower())]
	statuses = {}
	for row in rows:
		value = "Draft" if int(row["docstatus"] or 0) == 0 else row["status"] or "Submitted"
		statuses[value] = statuses.get(value, 0) + 1
	if status:
		rows = [row for row in rows if ("Draft" if int(row["docstatus"] or 0) == 0 else row["status"] or "Submitted") == status]
	start = max(int(start or 0), 0)
	limit = min(max(int(limit or 20), 1), 100)
	return {"total": len(rows), "rows": rows[start:start + limit], "project": p.name, "kind": kind,
		"company": p.company, "statuses": statuses, "can_create": bool(frappe.has_permission(KINDS[kind][0], "create"))}
