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


def _finished_goods_groups():
	"""Include readable descendants in the ERPNext Item Group nested set."""
	groups = {"Finished Goods"}
	if not frappe.has_permission("Item Group", "read"):
		return groups
	roots = frappe.get_list("Item Group", filters={"name": "Finished Goods"},
		fields=["lft", "rgt"], limit_page_length=1)
	if not roots or roots[0].lft is None or roots[0].rgt is None:
		return groups
	children = frappe.get_list("Item Group", filters={"lft": [">", roots[0].lft], "rgt": ["<", roots[0].rgt]},
		pluck="name", limit_page_length=0)
	groups.update(children)
	return groups


@frappe.whitelist()
def get_board():
	"""Return visible manufacturing requirements, orders and operations in stock UOM."""
	frappe.has_permission("Work Order", "read", throw=True)
	orders = _documents("Work Order", {"docstatus": ["!=", 2]})
	order_names = [order.name for order in orders]
	jobs = _documents("Job Card", {"docstatus": ["!=", 2], "work_order": ["in", order_names]}) if order_names else []
	plans = _documents("Production Plan", {"docstatus": ["!=", 2]})
	boms = _documents("BOM", {"docstatus": 1, "is_active": 1})
	manufactured = {(bom.item, bom.company) for bom in boms}
	sales_orders = _documents("Sales Order", {"docstatus": 1})
	finished_goods_groups = _finished_goods_groups()
	requirements = []
	for order in sales_orders:
		for item in order.get("items") or []:
			# Finished goods need to be visible before BOM creation, when the
			# user is still deciding how to plan production. Other item groups
			# remain eligible when they have an active BOM in this company.
			if item.get("item_group") not in finished_goods_groups and (item.item_code, order.company) not in manufactured:
				continue
			requirements.append({
				"id": item.name, "sales_order": order.name, "customer": order.customer,
				"project": item.project or order.project, "item": item.item_code,
				"item_name": item.item_name, "required_qty": item.stock_qty,
				"uom": item.stock_uom, "due_date": item.delivery_date, "modified": order.modified,
				"ordered_qty": item.qty, "delivered_qty": item.delivered_qty, "sales_uom": item.uom,
			})
	return {
		"requirements": requirements,
		"work_orders": [{
			"name": order.name, "sales_order": order.sales_order,
			"sales_order_item": order.get("sales_order_item"), "project": order.project,
			"item": order.production_item, "qty": order.qty, "produced_qty": order.produced_qty,
			"uom": order.stock_uom, "status": order.status, "docstatus": order.docstatus,
			"due_date": order.planned_end_date, "modified": order.modified,
		} for order in orders],
		"job_cards": [{
			"name": job.name, "work_order": job.work_order, "operation": job.operation,
			"workstation": job.workstation, "status": job.status, "docstatus": job.docstatus,
			"for_quantity": job.for_quantity, "total_completed_qty": job.total_completed_qty, "modified": job.modified,
		} for job in jobs],
		"plans": [{"name": plan.name, "docstatus": plan.docstatus, "modified": plan.modified,
			"items": [{"sales_order": row.sales_order, "sales_order_item": row.sales_order_item,
				"item": row.item_code} for row in (plan.get("po_items") or [])]}
			for plan in plans],
		"sales_available": frappe.has_permission("Sales Order", "read"),
		"jobs_available": frappe.has_permission("Job Card", "read"),
		"plans_available": frappe.has_permission("Production Plan", "read"),
	}


@frappe.whitelist()
def get_item_stock(items):
	"""Current item-level stock, filtered by Item, Bin and Warehouse permissions."""
	frappe.has_permission("Bin", "read", throw=True)
	item_codes = frappe.parse_json(items)
	if not isinstance(item_codes, list) or len(item_codes) > 50 or any(not isinstance(item, str) for item in item_codes):
		frappe.throw("Select up to 50 items.")
	item_codes = list(dict.fromkeys(item_codes))
	for item in item_codes:
		frappe.has_permission("Item", "read", item, throw=True)
	result = {item: [] for item in item_codes}
	if not item_codes:
		return result
	rows = frappe.get_list("Bin", filters={"item_code": ["in", item_codes], "actual_qty": [">", 0]},
		fields=["name", "item_code", "warehouse", "actual_qty", "reserved_qty"], limit_page_length=0)
	for row in rows:
		if not frappe.has_permission("Bin", "read", row.name) or not frappe.has_permission("Warehouse", "read", row.warehouse):
			continue
		result[row.item_code].append({"warehouse": row.warehouse, "actual_qty": row.actual_qty,
			"reserved_qty": row.reserved_qty})
	return result
