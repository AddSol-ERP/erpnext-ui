"""Synchronize the sales-line field on sites upgraded from the planning app."""

import frappe
from frappe.modules.import_file import import_file_by_path


def execute():
	path = frappe.get_app_path(
		"erpnext_ui", "addsol_sales_costing", "doctype", "operation_schedule_plan", "operation_schedule_plan.json"
	)
	import_file_by_path(path, force=True)
	frappe.clear_cache(doctype="Operation Schedule Plan")
	field = frappe.get_meta("Operation Schedule Plan", cached=False).get_field("sales_order_item")
	if not field or field.fieldtype != "Link" or field.options != "Sales Order Item" or field.hidden:
		frappe.throw("Operation Schedule Plan Sales Order Item metadata was not synchronized.")
	if not frappe.db.has_column("Operation Schedule Plan", "sales_order_item"):
		frappe.throw("Operation Schedule Plan Sales Order Item database column was not synchronized.")
	routing = frappe.get_meta("Operation Schedule Plan", cached=False).get_field("routing")
	if not routing or routing.fieldtype != "Link" or routing.options != "Routing" or routing.hidden:
		frappe.throw("Operation Schedule Plan Routing metadata was not synchronized.")
	if not frappe.db.has_column("Operation Schedule Plan", "routing"):
		frappe.throw("Operation Schedule Plan Routing database column was not synchronized.")
