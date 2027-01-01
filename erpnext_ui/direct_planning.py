"""Create a direct-planning BOM and production plan using native documents."""

import hashlib
import json
import math
import uuid

import frappe


def prepare_bom(project, line, quantity):
	"""Return a native BOM draft after checking project, settings and permissions.

	This does not submit the BOM or create a plan. The native controller can
	change row rates during validation, so callers must verify the resulting BOM
	and stock-accounting workflow before persisting it.
	"""
	project_doc = frappe.get_doc("Project", project)
	project_doc.check_permission("read")
	frappe.has_permission("BOM", "create", throw=True)
	company = project_doc.company
	if not company:
		frappe.throw("Set a company on the project before planning production.")
	name = frappe.db.get_value("UI Manufacturing Planning Settings", {"company": company}, "name")
	if not name:
		frappe.throw("Configure manufacturing planning for the project company.")
	# The caller may plan without being allowed to edit the system settings.
	settings = frappe.get_doc("UI Manufacturing Planning Settings", name)
	if settings.company != company or settings.planning_mode != "Direct planning":
		frappe.throw("Direct planning is not configured for the project company.")
	if not settings.placeholder_item or not settings.placeholder_uom:
		frappe.throw("Configure the placeholder item and UOM for direct planning.")
	placeholder = frappe.get_doc("Item", settings.placeholder_item)
	placeholder.check_permission("read")
	if placeholder.disabled or placeholder.is_stock_item or placeholder.has_variants:
		frappe.throw("The placeholder must be an enabled non-stock item without variants.")
	if settings.placeholder_uom != placeholder.stock_uom:
		frappe.throw("The placeholder UOM must match its stock UOM.")
	item = frappe.get_doc("Item", line.item_code)
	item.check_permission("read")
	if item.disabled or item.has_variants or not item.is_stock_item or not item.stock_uom:
		frappe.throw("Select an enabled finished stock item without variants.")
	# SellingController.set_qty_as_per_stock_uom already applied the order's
	# factor. The picker sends stock units, including for partial quantities.
	# BOM.validate_main_item forces the header UOM to the finished item's stock
	# UOM. Never put the sales conversion on the non-stock placeholder row.
	factor = float(line.conversion_factor or 0)
	if not line.uom or line.stock_uom != item.stock_uom:
		frappe.throw("Check the Sales Order line UOM and the finished item's stock UOM.")
	if not math.isfinite(factor) or factor <= 0 or (line.uom == line.stock_uom and factor != 1):
		frappe.throw("Check the conversion factor on the Sales Order line.")
	if not math.isfinite(quantity) or quantity <= 0:
		frappe.throw("Production quantity must be positive.")
	if item.name == placeholder.name:
		frappe.throw("The placeholder item cannot be the finished item.")
	currency = frappe.get_cached_value("Company", company, "default_currency")
	if not currency:
		frappe.throw("Set a default currency on the project company.")
	if settings.routing:
		frappe.get_doc("Routing", settings.routing).check_permission("read")
	bom = frappe.new_doc("BOM")
	bom.update({"project": project_doc.name, "company": company, "item": item.name,
		"uom": line.stock_uom, "quantity": quantity, "currency": currency, "is_active": 1,
		"is_default": 0, "with_operations": int(bool(settings.routing)),
		"routing": settings.routing or None, "rm_cost_as_per": "Valuation Rate"})
	bom.append("items", {"item_code": placeholder.name, "qty": 1, "uom": placeholder.stock_uom,
		"stock_uom": placeholder.stock_uom, "conversion_factor": 1, "rate": 0,
		"do_not_explode": 1, "include_item_in_manufacturing": 0})
	return bom


def operation_defaults(schedule, routing, catalog=None):
	"""Prefer the Operation workstation. A unique routing supplies batch and cost defaults."""
	heads = [item.operation_head for item in schedule.schedule_items]
	if not heads or len(set(heads)) != len(heads):
		frappe.throw("Select an operation plan with distinct operation heads.")
	mapped = {}
	stations = {}
	for op in frappe.get_list("Operation", filters={"custom_operation_head": ["in", heads]},
		fields=["name", "custom_operation_head", "workstation"], limit_page_length=0):
		stations[op.name] = op.get("workstation")
		mapped.setdefault(op.custom_operation_head, []).append(op.name)
	sources = {}
	if routing:
		doc = frappe.get_doc("Routing", routing)
		doc.check_permission("read")
		for row in doc.operations:
			sources.setdefault(row.operation, []).append(row)
	def defaults(name):
		matches = sources.get(name, [])
		source = matches[0] if len(matches) == 1 else {}
		station = stations.get(name) or source.get("workstation")
		return {"operation": name, "workstation": station,
			"time_in_mins": source.get("time_in_mins"), "batch_size": source.get("batch_size") or 1,
			"description": source.get("description"), "hour_rate": source.get("hour_rate") if station == source.get("workstation") else None}

	if catalog is not None:
		for op in frappe.get_list("Operation", fields=["name", "custom_operation_head", "workstation"],
			order_by="name asc", limit_page_length=0):
			stations[op.name] = op.get("workstation")
			if op.custom_operation_head not in heads:
				catalog.append(dict(defaults(op.name), custom_operation_head=op.custom_operation_head or None))
	unassigned = []
	if any(head not in mapped for head in heads):
		for op in frappe.get_list("Operation", filters={"custom_operation_head": ["is", "not set"]},
			fields=["name", "workstation"], order_by="name asc", limit_page_length=0):
			stations[op.name] = op.get("workstation")
			unassigned.append(op.name)
	result = []
	for index, head in enumerate(heads, 1):
		names = mapped.get(head, [])
		row = dict(defaults(names[0] if len(names) == 1 else None),
			sequence_id=index, custom_operation_head=head)
		item = schedule.schedule_items[index - 1]
		if item.get("start_date") and item.get("end_date"):
			from frappe.utils import date_diff

			row["estimated_days"] = date_diff(item.end_date, item.start_date) + 1
		if len(names) != 1:
			row["choices"] = [defaults(name) for name in names or unassigned]
			row["unmapped"] = not names
		result.append(row)
	return result


@frappe.whitelist(allow_guest=False)
def preview_direct_operations(project, sales_order, sales_order_item, operation_plan, include_catalog=0):
	from erpnext_ui.operation_planning import validate_selected_schedule

	order = frappe.get_doc("Sales Order", sales_order)
	order.check_permission("read")
	line = next((item for item in order.items if item.name == sales_order_item), None)
	if not line or order.project != project:
		frappe.throw("Select a valid project sales order line.")
	bom = prepare_bom(project, line, line.stock_qty)
	schedule = validate_selected_schedule(operation_plan, project, bom.company, line.parent, line.name)
	if str(include_catalog) == "1":
		catalog = []
		rows = operation_defaults(schedule, bom.routing, catalog)
		return {"rows": rows, "catalog": catalog}
	return operation_defaults(schedule, bom.routing)


def planned_minutes(workstation, days):
	"""Use the selected station's shift, or continuous time as in JobCard.check_workstation_time."""
	hours = float(workstation.total_working_hours or 0) if workstation.working_hours else 24
	minutes = days * hours * 60
	if not math.isfinite(minutes) or minutes <= 0:
		frappe.throw(f"Check the planned duration and working hours for {workstation.name}.")
	return minutes


def confirmed_operations(defaults, rows, catalog=None):
	if not isinstance(rows, list) or not rows:
		frappe.throw("Review all planned operations before creating the BOM.")
	expected = {row["custom_operation_head"]: row for row in defaults}
	additions = {row["operation"]: row for row in catalog or []}
	planned_heads = set(expected)
	used_heads = set()
	used = set()
	result = []
	previous = 0
	for row in rows:
		if not isinstance(row, dict) or not isinstance(row.get("operation"), str):
			frappe.throw("Invalid planned operation.")
		head = row.get("custom_operation_head")
		if head is not None and not isinstance(head, str):
			frappe.throw("Invalid operation head.")
		if head and head in used_heads:
			frappe.throw(f"Operation Head {head} can only be used once.")
		used_heads.add(head)
		op = expected.get(head) if head in planned_heads else additions.get(row["operation"])
		if op and op["custom_operation_head"] != head:
			frappe.throw("Operation mapping changed. Refresh the operation plan.")
		if op and "choices" in op:
			choice = next((item for item in op["choices"] if item["operation"] == row["operation"]), None)
			op = dict(choice, custom_operation_head=head) if choice else None
		if not op or op["operation"] != row["operation"]:
			frappe.throw("Operation mapping changed. Refresh the operation plan.")
		if row["operation"] in used:
			frappe.throw(f"Select a different Operation for {head}. Each Operation can only be used once.")
		used.add(row["operation"])
		sequence = row.get("sequence_id")
		if type(sequence) is not int or sequence < 1 or sequence not in (previous, previous + 1):
			frappe.throw("Use consecutive sequence numbers starting at 1. Parallel operations may share a number.")
		previous = sequence
		station = row.get("workstation")
		in_days = "estimated_days" in row
		duration = row.get("estimated_days" if in_days else "time_in_mins")
		if (not isinstance(station, str) or not station.strip() or type(duration) not in (int, float)
			or not math.isfinite(duration) or duration <= 0):
			frappe.throw(f"Enter a workstation and positive duration for {row['operation']}.")
		workstation = frappe.get_doc("Workstation", station)
		workstation.check_permission("read")
		minutes = planned_minutes(workstation, duration) if in_days else duration
		op = op.copy()
		op.pop("estimated_days", None)
		# Even older clients sending minutes confirm a whole operation. Without
		# fixed_time, WorkOrder.calculate_time scales it by qty / batch_size.
		op["fixed_time"] = 1
		if station != op["workstation"] or op["hour_rate"] is None:
			op["hour_rate"] = workstation.hour_rate
		result.append(dict(op, sequence_id=sequence, workstation=station, time_in_mins=minutes))
	return result


def validate_placeholder(bom, expected_item):
	"""Fail closed if native validation changed the placeholder or its cost.

	Call this after each native validation and before any insert or submission.
	It does not replace ERPNext validation or verify stock/ledger behavior.
	"""
	items = bom.get("items") or []
	if len(items) != 1 or items[0].get("item_code") != expected_item:
		frappe.throw("The generated BOM must contain only the configured placeholder item.")
	row = items[0]
	for field in ("rate", "base_rate", "amount", "base_amount"):
		try:
			value = float(row.get(field) or 0)
		except (TypeError, ValueError):
			frappe.throw("The generated BOM placeholder has an invalid cost.")
		if not math.isfinite(value) or value != 0:
			frappe.throw("The generated BOM placeholder must have zero cost after validation.")
	if row.get("include_item_in_manufacturing") not in (None, 0, "0", "") or row.get("bom_no"):
		frappe.throw("The generated BOM placeholder cannot be transferred or use a child BOM.")


def normalize_generated_placeholder(bom, method=None):
	"""Keep Frappe's item fetch from marking the temporary placeholder for issue."""
	expected_item = bom.flags.get("direct_planning_placeholder")
	if not expected_item:
		return
	items = bom.get("items") or []
	if len(items) != 1 or items[0].get("item_code") != expected_item:
		frappe.throw("The generated BOM must contain only the configured placeholder item.")
	items[0].update({"include_item_in_manufacturing": 0, "do_not_explode": 1, "bom_no": None})


def prepare_plan(project, bom_name, quantity, source_warehouse, fg_warehouse, planned_start):
	"""Prepare an unsaved plan for a submitted placeholder BOM.

	The caller is responsible for persisting the plan in the same transaction
	as the BOM and for validating the source item.
	"""
	from erpnext_ui.manufacturing import warehouse

	project_doc = frappe.get_doc("Project", project)
	project_doc.check_permission("read")
	frappe.has_permission("Production Plan", "create", throw=True)
	company = project_doc.company
	if not company:
		frappe.throw("Set a company on the project before planning production.")
	settings_name = frappe.db.get_value("UI Manufacturing Planning Settings", {"company": company}, "name")
	if not settings_name:
		frappe.throw("Configure manufacturing planning for the project company.")
	settings = frappe.get_doc("UI Manufacturing Planning Settings", settings_name)
	if settings.company != company or settings.planning_mode != "Direct planning" or not settings.placeholder_item:
		frappe.throw("Direct planning is not configured for the project company.")
	bom = frappe.get_doc("BOM", bom_name)
	bom.check_permission("read")
	if bom.company != company or bom.project != project_doc.name or bom.docstatus != 1 or not bom.is_active:
		frappe.throw("Select an active submitted BOM for this project and company.")
	validate_placeholder(bom, settings.placeholder_item)
	try:
		planned_qty = float(quantity)
	except (TypeError, ValueError):
		frappe.throw("Enter a valid production quantity.")
	if not math.isfinite(planned_qty) or planned_qty <= 0:
		frappe.throw("Production quantity must be positive.")
	if not planned_start:
		frappe.throw("Enter a planned start date.")
	warehouse(source_warehouse, company)
	warehouse(fg_warehouse, company)
	plan = frappe.new_doc("Production Plan")
	plan.update({"company": company, "project": project_doc.name, "get_items_from": "Sales Order",
		"for_warehouse": source_warehouse, "ignore_existing_ordered_qty": 1})
	plan.append("po_items", {"item_code": bom.item, "bom_no": bom.name, "stock_uom": bom.uom,
		"planned_qty": planned_qty, "planned_start_date": planned_start,
		"warehouse": fg_warehouse, "include_exploded_items": 1})
	return plan


PLAN_OPTION_FIELDS = ("include_non_stock_items", "include_subcontracted_items", "consider_minimum_order_qty",
	"include_safety_stock", "ignore_existing_ordered_qty", "combine_sub_items", "sub_assembly_warehouse",
	"skip_available_sub_assembly_item", "for_warehouse", "posting_date", "naming_series", "combine_items")
PLAN_OPTION_TABLES = {
	"mr_items": ("item_code", "item_name", "warehouse", "material_request_type", "quantity", "projected_qty",
		"actual_qty", "min_order_qty", "sales_order", "main_item_code", "requested_qty", "description", "uom",
		"from_warehouse", "safety_stock", "ordered_qty", "reserved_qty_for_production", "required_bom_qty",
		"conversion_factor", "schedule_date"),
	"sub_assembly_items": ("item_name", "qty", "bom_no", "production_plan_item", "parent_item_code", "bom_level",
		"uom", "stock_uom", "description", "production_item", "fg_warehouse", "type_of_manufacturing",
		"supplier", "schedule_date", "sales_order", "sales_order_item"),
}


def creation_options(payload):
	"""Keep only editable planning options, never source, company or BOM fields."""
	if not payload:
		return {}
	if isinstance(payload, str):
		payload = frappe.parse_json(payload)
	if not isinstance(payload, dict):
		frappe.throw("Invalid production planning options.")
	options = {field: payload[field] for field in PLAN_OPTION_FIELDS if field in payload}
	for field, columns in PLAN_OPTION_TABLES.items():
		if field in payload:
			if not isinstance(payload[field], list) or any(not isinstance(row, dict) for row in payload[field]):
				frappe.throw("Invalid production planning items.")
			options[field] = [{key: row[key] for key in columns if key in row} for row in payload[field]]
	return options


def create_documents(project, line, quantity, source_warehouse, fg_warehouse, planned_start, options=None, operation_plan=None, operation_source=None, operation_rows=None):
	"""Create a BOM and plan in the caller's request transaction.

	The caller must authorize the source line and handle idempotency. A failure
	must propagate so Frappe rolls back both documents.
	"""
	frappe.has_permission("Production Plan", "create", throw=True)
	frappe.has_permission("BOM", "submit", throw=True)
	bom = prepare_bom(project, line, quantity)
	if operation_plan:
		from erpnext_ui.operation_planning import validate_selected_schedule
		schedule = validate_selected_schedule(operation_plan, project, bom.company, line.parent, line.name)
		catalog = []
		defaults = operation_defaults(schedule, bom.routing, catalog)
		operations = confirmed_operations(defaults, operation_rows, catalog)
		bom.routing = None
		bom.with_operations = 1
		bom.set("operations", operations)
		expected_sequence = [(row["operation"], row["sequence_id"]) for row in operations]
	expected_item = bom.get("items")[0].get("item_code")
	bom.flags.direct_planning_placeholder = expected_item
	try:
		bom.insert()
		validate_placeholder(bom, expected_item)
		if operation_plan and [(row.get("operation"), row.get("sequence_id")) for row in bom.operations] != expected_sequence:
			frappe.throw("BOM validation changed the planned operation sequence.")
		bom.submit()
		validate_placeholder(bom, expected_item)
		if operation_plan and [(row.get("operation"), row.get("sequence_id")) for row in bom.operations] != expected_sequence:
			frappe.throw("BOM submission changed the planned operation sequence.")
		if bom.uom != line.stock_uom or not math.isclose(bom.quantity, quantity, rel_tol=0, abs_tol=1e-9):
			frappe.throw("The generated BOM output must match the selected production quantity and stock UOM.")
		if operation_plan and any(not row.get("fixed_time") for row in bom.operations):
			frappe.throw("The generated BOM must use Fixed Time for planned operations.")
	finally:
		bom.flags.pop("direct_planning_placeholder", None)
	plan = prepare_plan(project, bom.name, quantity, source_warehouse, fg_warehouse, planned_start)
	# Retain the exact source row and its transaction UOM and conversion factor.
	plan.append("sales_orders", {"sales_order": line.parent})
	plan.po_items[0].sales_order = line.parent
	plan.po_items[0].sales_order_item = line.name
	if operation_plan:
		plan.po_items[0].custom_operation_schedule_plan = operation_plan
		plan.po_items[0].custom_operation_source = operation_source
	for field, value in (options or {}).items():
		if field in PLAN_OPTION_TABLES:
			plan.set(field, [])
			for row in value:
				plan.append(field, row)
		else:
			plan.set(field, value)
	plan.insert()
	return plan


@frappe.whitelist(allow_guest=False, methods=["POST"])
def create_direct_plan(project, sales_order, sales_order_item, quantity, source_warehouse, fg_warehouse, planned_start, request_key, plan_options=None, operation_plan=None, operation_source=None, operation_rows=None):
	"""Create one plan per request key, using a project lock to serialize retries."""
	from erpnext_ui.manufacturing import warehouse

	try:
		key = str(uuid.UUID(str(request_key)))
		qty = float(quantity)
	except (ValueError, TypeError, AttributeError):
		frappe.throw("Enter a valid request and production quantity.")
	if not math.isfinite(qty) or qty <= 0:
		frappe.throw("Production quantity must be positive.")
	project_doc = frappe.get_doc("Project", project)
	project_doc.check_permission("read")
	frappe.has_permission("Production Plan", "create", throw=True)
	frappe.has_permission("BOM", "create", throw=True)
	frappe.has_permission("BOM", "submit", throw=True)
	# This lock also serializes a retry arriving before the first request commits.
	frappe.db.get_value("Project", project_doc.name, "name", for_update=True)
	options = creation_options(plan_options)
	payload = [project, sales_order, sales_order_item, qty, source_warehouse, fg_warehouse, planned_start]
	if operation_plan:
		if isinstance(operation_rows, str):
			operation_rows = json.loads(operation_rows)
		payload.append({"operation_plan": operation_plan, "operation_source": operation_source, "operations": operation_rows})
	if options:
		payload.append(options)
	digest = hashlib.sha256(json.dumps(payload, separators=(",", ":"), ensure_ascii=False, sort_keys=True).encode()).hexdigest()
	if frappe.db.exists("UI Direct Planning Request", key):
		previous = frappe.get_doc("UI Direct Planning Request", key)
		if previous.requested_by != frappe.session.user or previous.project != project or previous.payload_hash != digest:
			frappe.throw("This request key has already been used for different planning details.")
		plan = frappe.get_doc("Production Plan", previous.production_plan)
		plan.check_permission("read")
		return {"name": plan.name}
	order = frappe.get_doc("Sales Order", sales_order)
	order.check_permission("read")
	if order.docstatus != 1 or order.company != project_doc.company or order.project != project or order.status in ("Closed", "Cancelled", "On Hold"):
		frappe.throw("Select an active submitted sales order for this project and company.")
	row = next((row for row in order.items if row.name == sales_order_item), None)
	if not row:
		frappe.throw("Select a valid sales order item.")
	if operation_plan and operation_source != "Operation Plan":
		frappe.throw("Direct planning requires the selected Operation Plan.")
	if not operation_plan and frappe.db.exists("Operation Schedule Plan", {
		"sales_order": order.name, "sales_order_item": row.name, "docstatus": 1,
	}):
		frappe.throw("A submitted operation plan exists for this line. Reload and review its operations.")
	stock_qty = float(row.stock_qty or 0)
	if not math.isfinite(stock_qty) or qty > stock_qty:
		frappe.throw("Production quantity must not exceed the sales order item quantity in stock UOM.")
	if not planned_start:
		frappe.throw("Enter a planned start date.")
	warehouse(source_warehouse, project_doc.company)
	warehouse(fg_warehouse, project_doc.company)
	if options.get("sub_assembly_warehouse"):
		warehouse(options["sub_assembly_warehouse"], project_doc.company)
	if options.get("for_warehouse"):
		warehouse(options["for_warehouse"], project_doc.company)
	for field in PLAN_OPTION_TABLES:
		for option_row in options.get(field, []):
			item_code = option_row.get("item_code") or option_row.get("production_item")
			if item_code:
				frappe.get_doc("Item", item_code).check_permission("read")
			for warehouse_field in ("warehouse", "from_warehouse", "fg_warehouse"):
				if option_row.get(warehouse_field):
					warehouse(option_row[warehouse_field], project_doc.company)
			if option_row.get("sales_order") and option_row["sales_order"] != order.name:
				frappe.throw("Planning items must belong to the selected sales order.")
			if option_row.get("sales_order_item") and option_row["sales_order_item"] != row.name:
				frappe.throw("Planning items must belong to the selected sales order line.")
			if option_row.get("bom_no"):
				child_bom = frappe.get_doc("BOM", option_row["bom_no"])
				child_bom.check_permission("read")
				if child_bom.company != project_doc.company:
					frappe.throw("The subassembly BOM must belong to the project company.")
	plan = create_documents(
		project, row, qty, source_warehouse, fg_warehouse, planned_start, options,
		operation_plan=operation_plan, operation_source=operation_source, operation_rows=operation_rows,
	)
	# Internal idempotency record: permissions on the project, source, BOM and plan
	# are checked above; this bookkeeping DocType is not writable by clients.
	frappe.get_doc({"doctype": "UI Direct Planning Request", "request_key": key, "project": project,
		"requested_by": frappe.session.user, "payload_hash": digest, "bom": plan.po_items[0].bom_no,
		"production_plan": plan.name}).insert(ignore_permissions=True)
	return {"name": plan.name}
