"""Transfer the Planning module out of addsol_planning before it is uninstalled."""

import frappe


def execute():
	"""Make Frappe retain Planning DocTypes when the old app is removed."""
	if frappe.db.exists("Module Def", "Addsol Sales Costing"):
		frappe.db.set_value(
			"Module Def",
			"Addsol Sales Costing",
			"app_name",
			"erpnext_ui",
			update_modified=False,
		)
