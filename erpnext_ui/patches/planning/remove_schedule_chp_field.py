"""Synchronize the schedule row without the obsolete CHP field."""

import frappe

from erpnext_ui.patches.planning.sync_schedule_item_approval import execute as sync_schedule_item


def execute():
	sync_schedule_item()
	if frappe.get_meta("Operation Schedule Plan Item", cached=False).get_field("chp"):
		frappe.throw("Operation Schedule Plan Item still exposes the obsolete CHP field.")
