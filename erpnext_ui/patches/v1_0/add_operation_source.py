import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields


def execute():
	field = {"fieldname": "custom_operation_source", "label": "Operation Source", "fieldtype": "Select",
		"options": "\nOperation Plan\nBOM", "read_only": 1, "insert_after": "custom_operation_schedule_plan"}
	create_custom_fields({"Production Plan Item": [dict(field)], "Work Order": [dict(field)]})
	for doctype in ("Production Plan Item", "Work Order"):
		frappe.clear_cache(doctype=doctype)
