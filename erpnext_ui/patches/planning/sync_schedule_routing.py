"""Synchronize the Routing link on existing operation schedule sites."""

import frappe


def execute():
	frappe.reload_doc("addsol_sales_costing", "doctype", "operation_schedule_plan", force=True)
	frappe.clear_cache(doctype="Operation Schedule Plan")
	field = frappe.get_meta("Operation Schedule Plan").get_field("routing")
	if not field or field.fieldtype != "Link" or field.options != "Routing":
		frappe.throw("Operation Schedule Plan Routing metadata was not synchronized. Check the Addsol Sales Costing module source.")
	if not frappe.db.has_column("Operation Schedule Plan", "routing"):
		frappe.throw("Operation Schedule Plan Routing database column was not synchronized.")
