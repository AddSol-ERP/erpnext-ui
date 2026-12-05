"""Create a cutting plan and its required attachment in one request."""

import frappe


@frappe.whitelist(allow_guest=False, methods=["POST"])
def create_with_attachment(doc):
	from erpnext_ui.ui_documents import upload_document

	frappe.has_permission("Cutting Plan", "create", throw=True)
	if not frappe.request.files.get("file"):
		frappe.throw("Attach a document before saving this cutting plan.")
	values = frappe.parse_json(doc)
	if not isinstance(values, dict) or values.get("doctype") != "Cutting Plan" or values.get("name") or int(values.get("docstatus") or 0) != 0:
		frappe.throw("Provide a new draft cutting plan.")
	plan = frappe.get_doc(values)
	frappe.flags.cutting_plan_attachment_create = True
	try:
		plan.insert()
		attachment = upload_document("Cutting Plan", plan.name, "CUTTING_DOCUMENT")
		if not attachment:
			frappe.throw("The cutting plan attachment could not be saved.")
	finally:
		frappe.flags.cutting_plan_attachment_create = False
	return plan.as_dict()
