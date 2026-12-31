"""Permission-checked lookup of tentative schedules for production planning."""

import frappe


@frappe.whitelist(allow_guest=False)
def get_schedule_list_production_items(names):
	"""Resolve visible plan lines only through readable Sales Orders."""
	if isinstance(names, str):
		import json
		names = json.loads(names)
	if not isinstance(names, list) or len(names) > 100 or any(not isinstance(name, str) for name in names):
		frappe.throw("Select up to 100 operation plans.")
	if not names:
		return {}
	frappe.has_permission("Operation Schedule Plan", "read", throw=True)
	result, orders = {}, {}
	for plan in frappe.get_list("Operation Schedule Plan", filters={"name": ["in", names]},
		fields=["name", "sales_order", "sales_order_item"], limit_page_length=len(names)):
		if not plan.sales_order or not plan.sales_order_item:
			continue
		if plan.sales_order not in orders:
			try:
				order = frappe.get_doc("Sales Order", plan.sales_order)
				order.check_permission("read")
				orders[plan.sales_order] = {row.name: row for row in order.items}
			except (frappe.PermissionError, frappe.DoesNotExistError):
				orders[plan.sales_order] = {}
		line = orders[plan.sales_order].get(plan.sales_order_item)
		if line:
			result[plan.name] = {"item_code": line.item_code, "item_name": line.item_name}
	return result


def validate_selected_schedule(name, project, company, sales_order, sales_order_item):
	"""Reject stale or cross-line schedule links on every production-plan save."""
	ensure_selection_fields()
	plan = frappe.get_doc("Operation Schedule Plan", name)
	plan.check_permission("read")
	if (int(plan.docstatus or 0) != 1 or plan.project != project or plan.company != company
		or plan.sales_order != sales_order or plan.sales_order_item != sales_order_item):
		frappe.throw("The selected operation plan must be submitted and match the project, company and exact Sales Order line.")
	return plan


def ensure_selection_fields():
	if not all(frappe.get_meta(doctype).has_field(field)
		for doctype in ("Production Plan Item", "Work Order")
		for field in ("custom_operation_schedule_plan", "custom_operation_source")):
		frappe.throw("Update the app and run bench migrate before planning from an operation plan.")


@frappe.whitelist(allow_guest=False)
def get_project_production_schedules(project):
	"""List accessible submitted schedules with a still-pending sales line."""
	from erpnext_ui.api import get_project_pending_production_items

	ensure_selection_fields()
	lines = {row["row"]: row for row in get_project_pending_production_items(project)}
	frappe.has_permission("Operation Schedule Plan", "read", throw=True)
	result = []
	for header in frappe.get_list(
		"Operation Schedule Plan", filters={"project": project, "docstatus": 1},
		fields=["name", "sales_order", "sales_order_item"], order_by="modified desc",
		limit_page_length=0,
	):
		line = lines.get(header.sales_order_item)
		if not line or line["sales_order"] != header.sales_order:
			continue
		plan = frappe.get_doc("Operation Schedule Plan", header.name)
		plan.check_permission("read")
		result.append({"name": plan.name, "customer": getattr(plan, "customer", None), **line})
	return result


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
			"items": [{"name": row.name, "operation_head": row.operation_head, "description": row.description,
				"start_date": row.start_date, "end_date": row.end_date,
				"approval_template": row.get("approval_template"), "before_start_template": row.get("before_start_template"), "after_work_template": row.get("after_work_template")}
				for row in plan.schedule_items],
			"resources": [{"scope": scope, "operation_head": row.get("operation_head"), "resource_type": row.resource_type,
				"resource_source": row.get("resource_source"), "resource": row.get("employee") or row.get("workstation") or row.get("outsourced_team"),
				"planned_capacity": row.planned_capacity, "capacity_unit": row.capacity_unit}
				for scope, rows in (("plan", plan.get("plan_resource_assignments") or []), ("operation", plan.get("resource_assignments") or [])) for row in rows],
		})
	# Schedule read access does not imply permission to read linked masters.
	resources = [row for plan in result for row in plan["resources"]]
	for source, field in (("Employee", "employee_name"), ("Outsourced Team", "team_name")):
		rows = [row for row in resources if row["resource_source"] == source and row["resource"]]
		if not rows or not frappe.has_permission(source, "read"):
			continue
		names = {doc.name: doc.get(field) for doc in frappe.get_list(
			source, filters={"name": ["in", list({row["resource"] for row in rows})]},
			fields=["name", field], limit_page_length=0,
		)}
		for row in rows:
			row["resource_name"] = names.get(row["resource"])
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


@frappe.whitelist(allow_guest=False, methods=["POST"])
def link_legacy_schedule_line(name, sales_order_item):
	"""Attach a reviewed legacy plan to one exact line, retaining its history."""
	if frappe.session.user != "Administrator" and "System Manager" not in frappe.get_roles():
		frappe.throw("Only a System Manager can link legacy schedules.", frappe.PermissionError)
	frappe.db.get_value("Operation Schedule Plan", name, "name", for_update=True)
	plan = frappe.get_doc("Operation Schedule Plan", name)
	plan.check_permission("write")
	if plan.docstatus == 2 or plan.get("sales_order_item"):
		frappe.throw("Select a non-cancelled legacy plan that has no Sales Order line.")
	if not plan.sales_order or not sales_order_item:
		frappe.throw("Select the Sales Order and its item line.")
	order = frappe.get_doc("Sales Order", plan.sales_order)
	order.check_permission("read")
	line = next((row for row in order.items if row.name == sales_order_item), None)
	if not line or (plan.company and order.company != plan.company) or (plan.project and order.project != plan.project):
		frappe.throw("The Sales Order line must belong to the plan's Sales Order, project and company.")
	from erpnext_ui.schedule_uniqueness import ensure_unique_active_schedule
	ensure_unique_active_schedule(order.name, line.name, plan.name)
	if plan.get("work_order"):
		work_order = frappe.get_doc("Work Order", plan.work_order)
		work_order.check_permission("read")
		if (work_order.get("sales_order") and work_order.sales_order != order.name) or (work_order.get("sales_order_item") and work_order.sales_order_item != line.name):
			frappe.throw("The selected line conflicts with the plan's existing Work Order reference.")
	frappe.db.set_value("Operation Schedule Plan", plan.name, "sales_order_item", line.name)
	plan.add_comment("Info", text=f"Sales Order line linked by {frappe.session.user}: {line.name}")
	return {"name": plan.name, "sales_order_item": line.name}


@frappe.whitelist(allow_guest=False)
def preview_legacy_approval_rules():
	"""List existing detailed rules for review; never rewrite approvals."""
	if frappe.session.user != "Administrator" and "System Manager" not in frappe.get_roles():
		frappe.throw("Only a System Manager can review legacy approval rules.", frappe.PermissionError)
	return frappe.get_all("UI Operation Approval Rule", filters={"parenttype": ["in", ["Operation", "BOM", "Work Order", "Job Card"]],
		"approval_template": ["is", "not set"]}, fields=["name", "parenttype", "parent", "operation",
		"approval_point", "perspective", "instruction", "instruction_snapshot", "approval_role", "attachment_required", "approved_by"],
		order_by="parenttype, parent, idx", limit_page_length=0)
