"""Permission-filtered source records for the finished goods board."""

import frappe


def _documents(doctype, filters):
	"""List through Frappe permissions, then check each parent before reading children."""
	if not frappe.has_permission(doctype, "read"):
		return []
	rows = frappe.get_list(doctype, filters=filters, fields=["name"], limit_page_length=0)
	docs = []
	for row in rows:
		doc = frappe.get_doc(doctype, row.name)
		if frappe.has_permission(doctype, "read", doc):
			docs.append(doc)
	return docs


@frappe.whitelist()
def get_board():
	"""Return visible manufacturing requirements, orders and operations in stock UOM."""
	frappe.has_permission("Work Order", "read", throw=True)
	orders = _documents("Work Order", {"docstatus": ["!=", 2]})
	order_names = [order.name for order in orders]
	jobs = _documents("Job Card", {"docstatus": ["!=", 2], "work_order": ["in", order_names]}) if order_names else []
	boms = _documents("BOM", {"docstatus": 1, "is_active": 1})
	manufactured = {(bom.item, bom.company) for bom in boms}
	sales_orders = _documents("Sales Order", {"docstatus": 1})
	requirements = []
	for order in sales_orders:
		for item in order.get("items") or []:
			if (item.item_code, order.company) not in manufactured:
				continue
			requirements.append({
				"id": item.name, "sales_order": order.name, "customer": order.customer,
				"project": item.project or order.project, "item": item.item_code,
				"item_name": item.item_name, "required_qty": item.stock_qty,
				"uom": item.stock_uom, "due_date": item.delivery_date,
			})
	return {
		"requirements": requirements,
		"work_orders": [{
			"name": order.name, "sales_order": order.sales_order,
			"sales_order_item": order.get("sales_order_item"), "project": order.project,
			"item": order.production_item, "qty": order.qty, "produced_qty": order.produced_qty,
			"uom": order.stock_uom, "status": order.status, "docstatus": order.docstatus,
			"due_date": order.planned_end_date,
		} for order in orders],
		"job_cards": [{
			"name": job.name, "work_order": job.work_order, "operation": job.operation,
			"workstation": job.workstation, "status": job.status, "docstatus": job.docstatus,
			"for_quantity": job.for_quantity, "total_completed_qty": job.total_completed_qty,
		} for job in jobs],
		"sales_available": frappe.has_permission("Sales Order", "read") and frappe.has_permission("BOM", "read"),
		"jobs_available": frappe.has_permission("Job Card", "read"),
	}
