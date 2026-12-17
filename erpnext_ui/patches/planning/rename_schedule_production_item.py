"""Rename the schedule's Sales Order line selector without changing its link."""

import frappe

from erpnext_ui.patches.planning.sync_schedule_sales_line import execute as sync_schedule


def execute():
	sync_schedule()
	field = frappe.get_meta("Operation Schedule Plan", cached=False).get_field("sales_order_item")
	if not field or field.label != "Production Item":
		frappe.throw("Operation Schedule Plan Production Item label was not synchronized.")
