"""Resolve BOM table precision using Frappe's field and currency settings."""

import frappe

TABLES = {"BOM Item", "BOM Operation", "BOM Scrap Item", "BOM Explosion Item"}


def table_precision(doctype, currency=None):
	frappe.has_permission("BOM", "read", throw=True)
	if doctype not in TABLES:
		frappe.throw("Unsupported BOM table.")
	meta = frappe.get_meta(doctype)
	return {
		field.fieldname: frappe.get_precision(doctype, field.fieldname, currency=currency or None)
		for field in meta.fields
		if field.fieldname and field.fieldtype in ("Float", "Currency")
	}
