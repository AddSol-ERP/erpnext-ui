"""Fields linking QC transfer requests to the inspected stock."""

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields

FIELDS = {
	"Quality Inspection": [
		{"fieldname": "custom_qc_transfer_request", "label": "QC Transfer Request", "fieldtype": "Link", "options": "Material Request", "insert_after": "reference_name", "read_only": 1, "allow_on_submit": 1, "no_copy": 1},
	],
	"Company": [
		{"fieldname": "custom_qc_accepted_warehouse", "label": "QC Accepted Warehouse", "fieldtype": "Link", "options": "Warehouse", "insert_after": "default_in_transit_warehouse"},
		{"fieldname": "custom_qc_rejected_warehouse", "label": "QC Rejected Warehouse", "fieldtype": "Link", "options": "Warehouse", "insert_after": "custom_qc_accepted_warehouse"},
	],
	"Material Request Item": [
		{
			"fieldname": "custom_qc_batch",
			"label": "Inspected Batch",
			"fieldtype": "Link",
			"options": "Batch",
			"insert_after": "item_code",
			"read_only": 1,
			"no_copy": 1,
		},
		{
			"fieldname": "custom_qc_serial",
			"label": "Inspected Serial",
			"fieldtype": "Link",
			"options": "Serial No",
			"insert_after": "custom_qc_batch",
			"read_only": 1,
			"no_copy": 1,
		},
	],
}


def setup_qc_transfer_fields():
	missing = {
		dt: [field for field in fields if not frappe.get_meta(dt).has_field(field["fieldname"])]
		for dt, fields in FIELDS.items()
	}
	missing = {dt: fields for dt, fields in missing.items() if fields}
	if missing:
		create_custom_fields(missing)
		for doctype in missing:
			frappe.clear_cache(doctype=doctype)
