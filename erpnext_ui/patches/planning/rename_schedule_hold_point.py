"""Synchronize the Hold Point label without changing stored rule links."""

import frappe

from erpnext_ui.patches.planning.remove_schedule_chp_field import execute as sync_schedule_item


def execute():
	sync_schedule_item()
	field = frappe.get_meta("Operation Schedule Plan Item", cached=False).get_field("approval_template")
	if not field or field.label != "Hold Point":
		frappe.throw("Operation Schedule Plan Item Hold Point label was not synchronized.")
