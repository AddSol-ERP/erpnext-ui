"""Add a traceability link that does not change ERPNext's manufacturing mapper."""

from frappe.custom.doctype.custom_field.custom_field import create_custom_fields


def execute():
	create_custom_fields({"Material Request": [{
		"fieldname": "custom_store_job_card", "fieldtype": "Link", "label": "Store Job Card",
		"options": "Job Card", "insert_after": "custom_store_work_order", "read_only": 1,
	}]})
