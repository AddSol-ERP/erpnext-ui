import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields


def execute():
	field = {"fieldname": "custom_operation_schedule_plan", "label": "Operation Schedule Plan",
		"fieldtype": "Link", "options": "Operation Schedule Plan", "read_only": 1,
		"insert_after": "sales_order_item"}
	create_custom_fields({"Production Plan Item": [dict(field)], "Work Order": [dict(field)]})
	frappe.clear_cache(doctype="Production Plan Item")
	frappe.clear_cache(doctype="Work Order")
