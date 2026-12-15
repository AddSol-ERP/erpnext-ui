import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields


def execute():
	create_custom_fields({"Work Order": [
		{"fieldname": "custom_operation_plan_reviewed", "label": "I reviewed differences from the operation plan", "fieldtype": "Check", "insert_after": "sales_order_item"},
		{"fieldname": "custom_operation_plan_review_hash", "label": "Operation Plan Review", "fieldtype": "Data", "hidden": 1, "read_only": 1, "insert_after": "custom_operation_plan_reviewed"},
	]})
	frappe.clear_cache(doctype="Work Order")
