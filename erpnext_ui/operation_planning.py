"""Permission-checked lookup of tentative schedules for production planning."""

import frappe


@frappe.whitelist(allow_guest=False)
@frappe.validate_and_sanitize_search_inputs
def search_sales_order_items(doctype, txt, searchfield, start, page_len, filters):
	"""Search child rows through their permission-checked Sales Order parent."""
	order_name = (filters or {}).get("sales_order")
	if not order_name:
		return []
	order = frappe.get_doc("Sales Order", order_name)
	order.check_permission("read")
	term = (txt or "").casefold()
	rows = [(row.name, row.item_code, row.item_name, row.qty, row.uom) for row in order.items
		if term in " ".join(str(value or "") for value in (row.name, row.item_code, row.item_name)).casefold()]
	return rows[int(start):int(start) + int(page_len)]


@frappe.whitelist(allow_guest=False)
def get_sales_line_schedules(sales_order, sales_order_item):
	order = frappe.get_doc("Sales Order", sales_order)
	order.check_permission("read")
	if not any(row.name == sales_order_item for row in order.items):
		frappe.throw("The selected line does not belong to this Sales Order.")
	frappe.has_permission("Operation Schedule Plan", "read", throw=True)
	headers = frappe.get_list(
		"Operation Schedule Plan",
		filters={"sales_order": order.name, "sales_order_item": sales_order_item, "docstatus": 1},
		fields=["name", "project", "modified"],
		order_by="modified desc",
		limit_page_length=0,
	)
	result = []
	for header in headers:
		plan = frappe.get_doc("Operation Schedule Plan", header.name)
		plan.check_permission("read")
		result.append({
			"name": plan.name,
			"project": plan.project,
			"items": [{"operation_head": row.operation_head, "description": row.description,
				"start_date": row.start_date, "end_date": row.end_date,
				"approval_template": row.get("approval_template"), "chp": row.chp}
				for row in plan.schedule_items],
			"resources": [{"operation_head": row.get("operation_head"), "resource_type": row.resource_type,
				"resource": row.get("employee") or row.get("workstation") or row.get("outsourced_team"),
				"planned_capacity": row.planned_capacity, "capacity_unit": row.capacity_unit}
				for row in (plan.get("plan_resource_assignments") or []) + (plan.get("resource_assignments") or [])],
		})
	return result


@frappe.whitelist(allow_guest=False)
def preview_legacy_schedule_lines():
	"""List legacy plans and possible line links without changing documents."""
	if frappe.session.user != "Administrator" and "System Manager" not in frappe.get_roles():
		frappe.throw("Only a System Manager can review legacy schedules.", frappe.PermissionError)
	results = []
	for header in frappe.get_all("Operation Schedule Plan", filters={"docstatus": ["<", 2]},
		fields=["name", "sales_order", "sales_order_item", "work_order"], order_by="name"):
		if header.sales_order_item:
			continue
		lines = []
		if header.sales_order and frappe.db.exists("Sales Order", header.sales_order):
			order = frappe.get_doc("Sales Order", header.sales_order)
			lines = [{"name": row.name, "item_code": row.item_code, "qty": row.qty, "uom": row.uom} for row in order.items]
		results.append({"plan": header.name, "sales_order": header.sales_order,
			"work_order": header.work_order, "lines": lines})
	return results


@frappe.whitelist(allow_guest=False)
def preview_legacy_approval_rules():
	"""List existing detailed rules for review; never rewrite approvals."""
	if frappe.session.user != "Administrator" and "System Manager" not in frappe.get_roles():
		frappe.throw("Only a System Manager can review legacy approval rules.", frappe.PermissionError)
	return frappe.get_all("UI Operation Approval Rule", filters={"parenttype": ["in", ["Operation", "BOM", "Work Order", "Job Card"]],
		"approval_template": ["is", "not set"]}, fields=["name", "parenttype", "parent", "operation",
		"approval_point", "perspective", "instruction", "instruction_snapshot", "approval_role", "attachment_required", "approved_by"],
		order_by="parenttype, parent, idx", limit_page_length=0)
