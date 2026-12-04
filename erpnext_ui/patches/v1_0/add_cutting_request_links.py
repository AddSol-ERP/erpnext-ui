"""Keep source requests linked to the plan and the exact serial being moved."""

from frappe.custom.doctype.custom_field.custom_field import create_custom_fields


def execute():
	create_custom_fields({"Material Request": [
		{"fieldname": "custom_cutting_plan", "fieldtype": "Link", "label": "Cutting Plan", "options": "Cutting Plan", "insert_after": "job_card", "read_only": 1},
		{"fieldname": "custom_cutting_serial", "fieldtype": "Link", "label": "Cutting Source Serial", "options": "Serial No", "insert_after": "custom_cutting_plan", "read_only": 1},
		{"fieldname": "custom_cutting_batch", "fieldtype": "Link", "label": "Cutting Source Batch", "options": "Batch", "insert_after": "custom_cutting_serial", "read_only": 1},
	]})
