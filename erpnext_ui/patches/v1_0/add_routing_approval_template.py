"""Allow a routing operation to select a reusable approval rule."""
import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields


def execute():
	create_custom_fields({"BOM Operation": [{
		"fieldname": "custom_approval_template",
		"label": "Approval Rule",
		"fieldtype": "Link",
		"options": "UI Operation Approval Template",
		"insert_after": "operation",
	}]})
	frappe.clear_cache(doctype="BOM Operation")
