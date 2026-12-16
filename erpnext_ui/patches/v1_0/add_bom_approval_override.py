import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields


def execute():
	create_custom_fields({"BOM Operation": [{"fieldname": "custom_approval_override", "label": "Approval Selection Reviewed", "fieldtype": "Check", "hidden": 1, "default": "0", "insert_after": "custom_approval_template"}]})
	frappe.clear_cache(doctype="BOM Operation")
