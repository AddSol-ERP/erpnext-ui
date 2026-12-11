"""Validate the audit context of Store direct issues."""

import frappe


def validate_stock_entry_context(doc, method=None):
	"""Keep optional per-line project and work order consistent."""
	row_meta = frappe.get_meta("Stock Entry Detail")
	if not row_meta.has_field("custom_store_work_order"):
		return
	for row in doc.get("items") or []:
		order = row.get("custom_store_work_order")
		project = row.get("project")
		if order:
			info = frappe.db.get_value("Work Order", order, ["project", "company"], as_dict=True)
			if not info:
				frappe.throw("The selected Work Order does not exist.")
			if (project and info.project and info.project != project) or (doc.get("company") and info.company and info.company != doc.get("company")):
				frappe.throw("The selected Work Order must match the item's Project and Company.")
			if not project and info.project:
				row.set("project", info.project)


def validate_direct_issue(doc, method=None):
	if not doc.get("custom_store_direct_issue"):
		return
	if doc.get("purpose") != "Material Issue":
		frappe.throw("A direct Store issue must use Material Issue.")
	for row in doc.get("items") or []:
		if not row.get("s_warehouse") and not doc.get("from_warehouse"):
			frappe.throw("Select a source warehouse for every direct issue item.")
