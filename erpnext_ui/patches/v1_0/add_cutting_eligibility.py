"""Configure cutting on an operation and snapshot it on new job cards."""

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields


def execute():
	create_custom_fields({
		"Operation": [{"fieldname": "custom_cutting_required", "label": "Cutting Required", "fieldtype": "Check", "insert_after": "workstation", "default": "0"}],
		"Job Card": [{"fieldname": "custom_cutting_required", "label": "Cutting Required", "fieldtype": "Check", "insert_after": "operation", "default": "0", "read_only": 1}],
	})
	for doctype in ("Operation", "Job Card"):
		frappe.clear_cache(doctype=doctype)
