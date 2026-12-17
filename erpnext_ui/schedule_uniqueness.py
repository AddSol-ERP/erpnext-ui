"""Prevent concurrent active operation plans for the same sales line."""

import frappe
from frappe import _


def validate_active_schedule(doc, method=None):
	"""Enforce uniqueness through a document event regardless of module ownership."""
	if int(doc.docstatus or 0) == 2:
		return
	if not doc.get("sales_order") or not doc.get("sales_order_item"):
		frappe.throw(_("Select a Sales Order and Production Item before saving the Operation Schedule Plan."))
	line = frappe.db.get_value("Sales Order Item", doc.sales_order_item,
		["parent", "parenttype", "parentfield"], as_dict=True)
	if not line or line.parent != doc.sales_order or line.parenttype != "Sales Order" or line.parentfield != "items":
		frappe.throw(_("The selected Production Item must belong to the Sales Order."))
	ensure_unique_active_schedule(doc.sales_order, doc.sales_order_item, doc.name)


def ensure_unique_active_schedule(sales_order, sales_order_item, current_name=None):
	# Serialize competing inserts and legacy-link operations on the source row.
	# A locking read below observes the latest committed plans even when the
	# request previously established a repeatable-read snapshot.
	if not frappe.db.get_value("Sales Order Item", sales_order_item, "name", for_update=True):
		frappe.throw(_("The selected Production Item no longer exists."))
	duplicates = frappe.db.sql("""
		SELECT name FROM `tabOperation Schedule Plan`
		WHERE sales_order = %s AND sales_order_item = %s
		  AND docstatus < 2 AND name != %s
		LIMIT 1 FOR UPDATE
	""", (sales_order, sales_order_item, current_name or ""))
	if duplicates:
		frappe.throw(_("An active Operation Schedule Plan already exists for this Sales Order line. Open the existing plan instead."))
