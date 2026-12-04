"""Move standard DocType ownership without renaming or deleting records."""

import frappe


def execute():
	for name in ("Cutting Plan", "Cutting Plan Job", "Cutting Plan Piece", "Cutting Source Receipt", "Cutting Work Session", "Cutting Work Session Job"):
		module = frappe.db.get_value("DocType", name, "module")
		if module and module not in ("Addsol Nl Custom", "Addsol Erpnext UI"):
			frappe.throw(f"Cannot install cutting: DocType {name} already belongs to module {module}.")
		if module == "Addsol Nl Custom":
			frappe.db.set_value("DocType", name, "module", "Addsol Erpnext UI", update_modified=False)
			frappe.clear_cache(doctype=name)
