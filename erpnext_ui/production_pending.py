"""Remaining production quantity for sales-order-linked production plans."""

import math

import frappe
from frappe.utils import flt


def pending_quantity(row, planned_qty=0):
	"""Return stock-UOM quantity left after plans, work orders or delivery."""
	factor = flt(row.get("conversion_factor")) or 1
	ordered = flt(row.get("stock_qty")) or flt(row.get("qty")) * factor
	committed = max(flt(planned_qty), flt(row.get("work_order_qty")) * factor,
		flt(row.get("delivered_qty")) * factor, 0)
	return max(0, ordered - committed)


def planned_quantity(sales_order_item, exclude_plan=None):
	rows = frappe.db.sql("""
		SELECT COALESCE(SUM(item.planned_qty), 0)
		FROM `tabProduction Plan Item` item
		INNER JOIN `tabProduction Plan` plan ON plan.name = item.parent
		WHERE item.parenttype = 'Production Plan' AND item.sales_order_item = %s
		  AND plan.docstatus < 2 AND plan.name != %s
	""", (sales_order_item, exclude_plan or ""))
	return flt(rows[0][0]) if rows else 0


def ensure_unique_production_plan(sales_order_item, current_plan=None):
	"""Check active plans using a current read after locking the source line."""
	duplicates = frappe.db.sql("""
		SELECT plan.name
		FROM `tabProduction Plan Item` item
		INNER JOIN `tabProduction Plan` plan ON plan.name = item.parent
		WHERE item.parenttype = 'Production Plan' AND item.sales_order_item = %s
		  AND plan.docstatus < 2 AND plan.name != %s
		LIMIT 1 FOR UPDATE
	""", (sales_order_item, current_plan or ""))
	if duplicates:
		frappe.throw("An active Production Plan already exists for this Sales Order line. Open the existing plan instead.")


def has_active_production_plan(sales_order_item):
	return bool(frappe.db.sql("""
		SELECT plan.name FROM `tabProduction Plan Item` item
		INNER JOIN `tabProduction Plan` plan ON plan.name = item.parent
		WHERE item.parenttype = 'Production Plan' AND item.sales_order_item = %s
		  AND plan.docstatus < 2 LIMIT 1
	""", (sales_order_item,)))


def validate_sales_order_quantities(doc, method=None):
	"""Serialize checks on each source line; ignore plans without a sales-order line."""
	if int(doc.docstatus or 0) == 2:
		return
	before = doc.get_doc_before_save()
	previous = {}
	for old in (before.get("po_items") or []) if before else []:
		if old.get("sales_order_item"):
			previous[old.sales_order_item] = previous.get(old.sales_order_item, 0) + flt(old.planned_qty)
	rows = [row for row in (doc.get("po_items") or []) if row.get("sales_order_item")]
	by_line = {}
	for row in rows:
		if row.get("custom_operation_schedule_plan") and not row.get("custom_operation_source") and before:
			old = next((item for item in (before.get("po_items") or []) if item.name == row.name), None)
			if old and old.get("custom_operation_schedule_plan") == row.custom_operation_schedule_plan and not old.get("custom_operation_source"):
				row.custom_operation_source = "BOM"
		if row.get("custom_operation_source") and (not row.get("custom_operation_schedule_plan") or row.custom_operation_source not in ("Operation Plan", "BOM")):
			frappe.throw("Select a valid operation source for the selected operation plan.")
		if row.get("custom_operation_schedule_plan"):
			if row.get("custom_operation_source") not in ("Operation Plan", "BOM"):
				frappe.throw("Select an operation source for the selected operation plan.")
			from erpnext_ui.operation_planning import validate_selected_schedule
			validate_selected_schedule(row.custom_operation_schedule_plan, doc.project, doc.company,
				row.sales_order, row.sales_order_item)
		by_line.setdefault(row.sales_order_item, []).append(row)
	if any(row.get("custom_operation_schedule_plan") and not row.get("sales_order_item") for row in doc.get("po_items") or []):
		frappe.throw("An operation plan requires its exact Sales Order line.")
	for line_name in sorted(by_line):
		frappe.db.get_value("Sales Order Item", line_name, "name", for_update=True)
		line = frappe.get_doc("Sales Order Item", line_name)
		order = frappe.get_doc("Sales Order", line.parent)
		order.check_permission("read")
		if order.docstatus != 1 or order.company != doc.company or (doc.project and order.project != doc.project):
			frappe.throw("The sales order must be submitted and match the production plan's project and company.")
		if any(row.sales_order != order.name or row.item_code != line.item_code for row in by_line[line_name]):
			frappe.throw("The production item must match its sales order line.")
		ensure_unique_production_plan(line_name, doc.name)
		quantity = sum(flt(row.planned_qty) for row in by_line[line_name])
		if not math.isfinite(quantity) or quantity <= 0:
			frappe.throw("Production quantity must be positive.")
		# Existing plan quantities may already have been delivered or converted
		# into work orders; do not count their progress against the same plan again.
		if quantity <= previous.get(line_name, 0):
			continue
		old_quantity = previous.get(line_name, 0)
		pending = pending_quantity(line, planned_quantity(line_name, doc.name) + old_quantity)
		if quantity - old_quantity > pending + 1e-9:
			frappe.throw(f"Production quantity exceeds the pending quantity for sales order item {line_name} ({pending:g}).")
