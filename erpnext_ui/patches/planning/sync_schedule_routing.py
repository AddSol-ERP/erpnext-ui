"""Synchronize the Routing link on existing operation schedule sites."""

import frappe
from frappe.modules.import_file import import_file_by_path


def execute():
	# Both the old planning app and erpnext_ui can register this module during
	# cutover. reload_doc resolves through the installed-app module map, which
	# can still point to the old app even after Module Def ownership changes.
	path = frappe.get_app_path(
		"erpnext_ui", "addsol_sales_costing", "doctype", "operation_schedule_plan", "operation_schedule_plan.json"
	)
	import_file_by_path(path, force=True)
	frappe.clear_cache(doctype="Operation Schedule Plan")
	field = frappe.get_meta("Operation Schedule Plan", cached=False).get_field("routing")
	if not field or field.fieldtype != "Link" or field.options != "Routing":
		frappe.throw("Operation Schedule Plan Routing metadata was not synchronized. Check the Addsol Sales Costing module source.")
	if not frappe.db.has_column("Operation Schedule Plan", "routing"):
		frappe.throw("Operation Schedule Plan Routing database column was not synchronized.")
