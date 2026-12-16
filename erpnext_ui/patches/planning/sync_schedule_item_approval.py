"""Synchronize per-operation approval selection on existing planning sites."""

import frappe
from frappe.modules.import_file import import_file_by_path


def execute():
	path = frappe.get_app_path(
		"erpnext_ui", "addsol_sales_costing", "doctype", "operation_schedule_plan_item", "operation_schedule_plan_item.json"
	)
	import_file_by_path(path, force=True)
	frappe.clear_cache(doctype="Operation Schedule Plan Item")
	field = frappe.get_meta("Operation Schedule Plan Item", cached=False).get_field("approval_template")
	if not field or field.fieldtype != "Link" or field.options != "UI Operation Approval Template" or field.hidden:
		frappe.throw("Operation Schedule Plan Item Approval Rule metadata was not synchronized.")
	if not frappe.db.has_column("Operation Schedule Plan Item", "approval_template"):
		frappe.throw("Operation Schedule Plan Item Approval Rule database column was not synchronized.")
