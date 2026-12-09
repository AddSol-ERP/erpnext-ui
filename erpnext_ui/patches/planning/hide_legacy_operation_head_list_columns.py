"""Remove legacy operation head fields from Operation and operation-row lists."""

import frappe


def execute():
	frappe.db.set_value(
		"Custom Field",
		{
			"dt": ("in", ("Operation", "BOM Operation", "Work Order Operation")),
			"fieldname": ("in", ("custom_operation_cost_head", "custom_operation_schedule_head")),
		},
		{"hidden": 1, "read_only": 1, "in_list_view": 0},
		update_modified=False,
	)
	frappe.clear_cache()
