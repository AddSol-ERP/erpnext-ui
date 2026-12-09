"""Transfer module ownership of existing PreDesign custom fields."""

import frappe


def execute():
	for doctype, fieldname in (
		("Item", "cost_head"),
		("Quotation", "predesign_cost"),
		("Sales Order", "predesign_cost"),
		("Project", "predesign_cost"),
	):
		name = frappe.db.get_value("Custom Field", {"dt": doctype, "fieldname": fieldname}, "name")
		if name:
			frappe.db.set_value("Custom Field", name, "module", "Addsol Sales Costing", update_modified=False)
