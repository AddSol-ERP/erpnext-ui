"""Project manufacturing projections. Native controllers own planning and stock accounting."""

import math

import frappe
from frappe.utils import flt


def readable(doctype, name):
	doc = frappe.get_doc(doctype, name)
	doc.check_permission("read")
	return doc


def warehouse(name, company):
	doc = readable("Warehouse", name)
	if doc.company != company or doc.is_group or doc.disabled:
		frappe.throw("Select an enabled leaf warehouse in the project company.")
	return name


@frappe.whitelist()
def work_order_item_defaults(item_code, company=None):
	"""Return item details and a permitted company-specific source warehouse."""
	if not (frappe.has_permission("Work Order", "create") or frappe.has_permission("Work Order", "write")):
		frappe.throw("You do not have permission to edit Work Orders.", frappe.PermissionError)
	item = readable("Item", item_code)
	if item.disabled or not item.is_stock_item or item.has_variants or not item.stock_uom:
		frappe.throw("Select an enabled stock item with a stock UOM.")
	default_warehouse = ""
	if company:
		from erpnext.stock.doctype.item.item import get_item_defaults

		readable("Company", company)
		candidate = get_item_defaults(item.name, company).get("default_warehouse")
		if candidate and frappe.has_permission("Warehouse", "read", candidate):
			row = frappe.db.get_value("Warehouse", candidate, ["company", "is_group", "disabled"], as_dict=True)
			if row and row.company == company and not row.is_group and not row.disabled:
				default_warehouse = candidate
	return {
		"item_name": item.item_name, "description": item.description, "stock_uom": item.stock_uom,
		"allow_alternative_item": item.allow_alternative_item,
		"include_item_in_manufacturing": item.include_item_in_manufacturing,
		"source_warehouse": default_warehouse,
	}


def request_job_material(job_card, item_code, qty, source_warehouse, schedule_date):
	"""Request a stock transfer to WIP, retaining job context without changing WO totals."""
	from frappe.utils import getdate, nowdate

	frappe.has_permission("Material Request", "create", throw=True)
	frappe.has_permission("Material Request", "submit", throw=True)
	if not frappe.get_meta("Material Request").has_field("custom_store_job_card"):
		frappe.throw("The job-card material request field is unavailable. Migrate the ERP UI app.")
	card = readable("Job Card", job_card)
	if card.docstatus == 2 or card.status in ("Completed", "Cancelled") or not card.work_order:
		frappe.throw("Select an active job card with a work order.")
	order = readable("Work Order", card.work_order)
	if order.docstatus != 1 or order.status in ("Stopped", "Closed", "Completed", "Cancelled"):
		frappe.throw("Select an active submitted work order.")
	item = readable("Item", item_code)
	if item.disabled or not item.is_stock_item or item.has_variants or not item.stock_uom:
		frappe.throw("Select an enabled stock item.")
	try:
		quantity = float(qty)
	except (TypeError, ValueError):
		frappe.throw("Enter a valid quantity.")
	if not math.isfinite(quantity) or quantity <= 0:
		frappe.throw("Quantity must be greater than zero.")
	if not schedule_date or getdate(schedule_date) < getdate(nowdate()):
		frappe.throw("Select a needed-by date that is today or later.")
	if not source_warehouse or not order.wip_warehouse:
		frappe.throw("A source warehouse and work-in-progress warehouse are required.")
	warehouse(source_warehouse, order.company)
	warehouse(order.wip_warehouse, order.company)
	if source_warehouse == order.wip_warehouse:
		frappe.throw("Source and work-in-progress warehouses must differ.")
	if card.project and order.project and card.project != order.project:
		frappe.throw("The job card and work order projects do not match.")
	request = frappe.new_doc("Material Request")
	request.material_request_type = "Material Transfer"
	request.company = order.company
	request.schedule_date = schedule_date
	request.custom_store_job_card = card.name
	if frappe.get_meta("Material Request").has_field("custom_store_work_order"):
		request.custom_store_work_order = order.name
	request.append("items", {
		"item_code": item.name, "qty": quantity, "uom": item.stock_uom,
		"stock_uom": item.stock_uom, "conversion_factor": 1, "schedule_date": schedule_date,
		"from_warehouse": source_warehouse, "warehouse": order.wip_warehouse,
		"project": order.project or card.project,
	})
	request.insert()
	request.submit()
	return {"name": request.name}


def warehouse_defaults(company):
	"""Offer configured defaults only when they are usable by this user/company."""
	candidates = {
		"source": frappe.db.get_single_value("Stock Settings", "default_warehouse"),
		"wip": frappe.db.get_single_value("Manufacturing Settings", "default_wip_warehouse"),
		"fg": frappe.db.get_single_value("Manufacturing Settings", "default_fg_warehouse"),
	}
	defaults = {}
	for key, name in candidates.items():
		if not isinstance(name, str) or not name or not frappe.has_permission("Warehouse", "read", name):
			defaults[key] = ""
			continue
		row = frappe.db.get_value("Warehouse", name, ["company", "is_group", "disabled"], as_dict=True)
		defaults[key] = name if row and row.get("company") == company and not row.get("is_group") and not row.get("disabled") else ""
	return defaults


def planning_mode(company):
	"""Expose only the mode, after project access is checked by the caller."""
	mode = frappe.db.get_value("UI Manufacturing Planning Settings", {"company": company}, "planning_mode")
	if not mode:
		return "BOM-based"
	if mode not in ("BOM-based", "Direct planning"):
		frappe.throw("Invalid manufacturing planning mode configured for this company.")
	return mode


def copy_request_sales_lines(plan, request, allowed, company, project):
	"""Copy only explicit, permission-checked request-to-order line links."""
	request_rows = {item.name: item for item in request.items if item.name in allowed}
	for row in plan.po_items:
		source_row = request_rows.get(row.material_request_item)
		if not source_row or not getattr(source_row, "sales_order", None) or not getattr(source_row, "sales_order_item", None):
			continue
		order = readable("Sales Order", source_row.sales_order)
		line = next((item for item in order.items if item.name == source_row.sales_order_item), None)
		if not line or order.company != company or order.project != project or line.item_code != row.item_code:
			frappe.throw("The Material Request item's Sales Order line does not match this project and production item.")
		row.sales_order = order.name
		row.sales_order_item = line.name


def workspace(project):
	"""Read only permission-filtered parents; child rows never bypass their parent."""
	p = readable("Project", project)
	result = {"project": p.as_dict(), "warehouse_defaults": warehouse_defaults(p.company),
		"planning_mode": planning_mode(p.company)}
	for key, dt, filters in (
		("boms", "BOM", {"project": project, "company": p.company, "is_active": 1, "docstatus": 1}),
		("draft_boms", "BOM", {"project": project, "company": p.company, "docstatus": 0}),
		("sales_orders", "Sales Order", {"project": project, "company": p.company, "docstatus": 1}),
		("plans", "Production Plan", {"project": project, "docstatus": ["!=", 2]}),
		("work_orders", "Work Order", {"project": project, "docstatus": ["!=", 2]}),
		("all_work_orders", "Work Order", {"project": project}),
	):
		result[key] = []
		if frappe.has_permission(dt, "read"):
			for row in frappe.get_list(dt, filters=filters, fields=["name"], limit_page_length=0):
				result[key].append(readable(dt, row.name).as_dict())
	result["material_requests"] = []
	if frappe.has_permission("Material Request", "read"):
		# Parent permission filtering first: querying items.project from a parent list cross-joins.
		for row in frappe.get_list(
			"Material Request",
			filters={"docstatus": 1, "company": p.company, "material_request_type": "Manufacture"},
			limit_page_length=0,
		):
			doc = readable("Material Request", row.name)
			if any(item.project == project for item in doc.items):
				result["material_requests"].append({"name": doc.name})
	result["job_cards"] = []
	orders = [d["name"] for d in result["work_orders"]]
	if orders and frappe.has_permission("Job Card", "read"):
		for row in frappe.get_list(
			"Job Card",
			filters={"work_order": ["in", orders], "docstatus": ["!=", 2]},
			fields=["name"],
			limit_page_length=0,
		):
			result["job_cards"].append(readable("Job Card", row.name).as_dict())
	return result


def prepare_plan(project, source, source_name, qty, source_warehouse, fg_warehouse, planned_start, bom_items=None, request_item=None):
	"""Build an unsaved native plan; explicitly authorize sources before native SQL/mappers."""
	from erpnext.manufacturing.doctype.production_plan.production_plan import get_items_for_material_requests

	p = readable("Project", project)
	if planning_mode(p.company) != "BOM-based":
		frappe.throw("Creating production plans in Direct planning mode is not available yet.")
	frappe.has_permission("Production Plan", "create", throw=True)
	frappe.has_permission("BOM", "read", throw=True)
	warehouse(source_warehouse, p.company)
	warehouse(fg_warehouse, p.company)
	plan = frappe.new_doc("Production Plan")
	plan.update(
		{
			"company": p.company,
			"project": project,
			"get_items_from": "Sales Order",
			"for_warehouse": source_warehouse,
			"ignore_existing_ordered_qty": 1,
		}
	)
	if source == "BOM":
		items = frappe.parse_json(bom_items) if bom_items is not None else [{"bom": source_name, "qty": qty}]
		if not isinstance(items, list) or not items:
			frappe.throw("Select at least one BOM.")
		if len(items) != 1:
			frappe.throw("A production plan can use only one BOM at a time.")
		seen = set()
		for item in items:
			if not isinstance(item, dict) or not item.get("bom") or item["bom"] in seen:
				frappe.throw("Select each BOM only once.")
			seen.add(item["bom"])
			bom = readable("BOM", item["bom"])
			if bom.project != project or bom.company != p.company or bom.docstatus != 1 or not bom.is_active:
				frappe.throw("Select an active submitted BOM for this project and company.")
			quantity = flt(item.get("qty"))
			if not math.isfinite(quantity) or quantity <= 0:
				frappe.throw("Production quantity must be positive.")
			plan.append("po_items", {"item_code": bom.item, "bom_no": bom.name, "planned_qty": quantity,
				"stock_uom": bom.uom, "include_exploded_items": 1})
	elif source in ("Sales Order", "Material Request"):
		doc = readable(source, source_name)
		if doc.company != p.company or doc.docstatus != 1:
			frappe.throw("Select a submitted source in the project company.")
		if source == "Sales Order":
			if doc.project != project:
				frappe.throw("Sales Order does not belong to this project.")
			plan.append("sales_orders", {"sales_order": doc.name})
		else:
			if doc.material_request_type != "Manufacture" or not any(i.project == project for i in doc.items):
				frappe.throw("Select a Manufacture request for this project.")
			plan.get_items_from = source
			plan.append("material_requests", {"material_request": doc.name})
		plan.get_items()
		if source == "Material Request":
			allowed = {i.name for i in doc.items if i.project == project}
			if request_item:
				selected = next((i for i in doc.items if i.name == request_item and i.name in allowed), None)
				if not selected:
					frappe.throw("Select a production item from this project's manufacture request.")
				pending = (flt(selected.qty) - flt(selected.ordered_qty)) * flt(selected.conversion_factor)
				quantity = flt(qty)
				if not math.isfinite(quantity) or quantity <= 0 or quantity > pending:
					frappe.throw("Production quantity must be positive and within the outstanding request quantity.")
				allowed = {request_item}
			plan.set("po_items", [i for i in plan.po_items if i.material_request_item in allowed])
			# ERPNext's mapper skips rows without an explicitly selected or default BOM,
			# even when the project has a suitable submitted BOM for the item.
			mapped = {i.material_request_item for i in plan.po_items}
			missing = []
			for item in doc.items:
				pending = (flt(item.qty) - flt(item.ordered_qty)) * flt(item.conversion_factor)
				if item.name not in allowed or item.name in mapped or pending <= 0:
					continue
				candidates = frappe.get_list(
					"BOM",
					filters={"project": project, "company": p.company, "item": item.item_code,
						"docstatus": 1, "is_active": 1},
					fields=["name"], limit_page_length=0,
				)
				if len(candidates) > 1:
					frappe.throw(f"Multiple project BOMs found for {item.item_code}. Select a BOM on the Material Request item.")
				if candidates:
					bom = readable("BOM", candidates[0].name)
					missing.append(frappe._dict({"name": item.name, "parent": doc.name,
						"item_code": item.item_code, "warehouse": item.warehouse,
						"description": item.description, "bom_no": bom.name,
						"pending_qty": pending, "parent_item": None}))
			if missing:
				plan.add_items(missing)
				plan.calculate_total_planned_qty()
			# Preserve explicit Sales Order line references from the request. Never
			# infer one from item code; multiple order lines can share an item.
			copy_request_sales_lines(plan, doc, allowed, p.company, project)
			if request_item:
				for row in plan.po_items:
					row.planned_qty = quantity
				plan.calculate_total_planned_qty()
	else:
		frappe.throw("Unknown production source.")
	if not plan.po_items:
		frappe.throw("No outstanding production items with a BOM were found.")
	if len({row.bom_no for row in plan.po_items}) > 1:
		frappe.throw("A production plan can use only one BOM at a time. Choose a source with one BOM.")
	for row in plan.po_items:
		bom = readable("BOM", row.bom_no)
		if bom.company != p.company or bom.docstatus != 1 or not bom.is_active:
			frappe.throw("All production items need active submitted BOMs in the project company.")
		row.warehouse = fg_warehouse
		row.planned_start_date = planned_start
		row.include_exploded_items = 1
	# Native calculator supplies stock UOM, full requirement and warehouse availability.
	frappe.has_permission("Item", "read", throw=True)
	frappe.has_permission("Bin", "read", throw=True)
	plan.set("mr_items", get_items_for_material_requests(plan.as_dict()))
	return plan.as_dict()


def apply_planned_operations(order, schedule, sequences=None):
	"""Use the confirmed direct BOM list or match regular BOM rows in schedule order.

	Direct plans already have confirmed estimates. For a regular BOM the
	explicit Operation Plan choice uses inclusive dates on the new draft only.
	"""
	by_head = {}
	for row in order.get("operations") or []:
		head = row.get("custom_operation_head") or frappe.db.get_value("Operation", row.operation, "custom_operation_head")
		if head:
			by_head.setdefault(head, []).append(row)
	chosen = []
	for planned in schedule.schedule_items:
		matches = by_head.get(planned.operation_head, [])
		if sequences is not None and not matches:
			continue
		if len(matches) != 1:
			frappe.throw(f"Operation head {planned.operation_head} needs exactly one matching BOM operation; found {len(matches)}. Update the BOM or choose BOM operations.")
		chosen.append((planned, matches[0]))
	if sequences is not None:
		planned_names = {row.operation for _, row in chosen}
		chosen.extend((None, row) for row in order.operations if row.operation not in planned_names)
		if len(chosen) != len(sequences) or {row.operation for _, row in chosen} != set(sequences):
			frappe.throw("Work Order operations must match the generated BOM.")
	if not chosen:
		frappe.throw("The selected operation plan has no operations.")
	if sequences is not None:
		if any(not sequences.get(row.operation) for _, row in chosen):
			frappe.throw("Missing operation sequence in the generated BOM.")
		chosen.sort(key=lambda pair: sequences[pair[1].operation])
	order.set("operations", [row for _, row in chosen])
	order.set("custom_approval_rules", [])
	for index, (planned, row) in enumerate(chosen, start=1):
		row.idx = index
		row.sequence_id = sequences[row.operation] if sequences is not None else index
		if sequences is None and planned.get("start_date") and planned.get("end_date") and row.workstation:
			from frappe.utils import date_diff
			from erpnext_ui.direct_planning import planned_minutes

			station = readable("Workstation", row.workstation)
			row.time_in_mins = planned_minutes(station, date_diff(planned.end_date, planned.start_date) + 1)
			row.batch_size = order.qty
		if planned is None:
			continue
		row.custom_operation_head = planned.operation_head
		row.custom_approval_stage = None
		row.custom_approval_role = None
		row.custom_approval_reason = None
		for template in filter(None, (planned.get("before_start_template"), planned.get("after_work_template"), planned.get("approval_template"))):
			order.append("custom_approval_rules", {"operation": row.operation, "operation_row": row.name,
				"approval_template": template})


def apply_schedule_dates(order, schedule):
	"""Prefill editable day boundaries only for uniquely matched operations."""
	from collections import Counter

	operations = order.get("operations") or []
	heads = [row.get("custom_operation_head") or frappe.db.get_value("Operation", row.operation, "custom_operation_head") for row in operations]
	counts = Counter(heads)
	planned = {row.operation_head: row for row in schedule.schedule_items}
	for row, head in zip(operations, heads):
		if not head or counts[head] != 1 or head not in planned:
			continue
		item = planned[head]
		row.custom_operation_head = head
		if item.start_date and not row.get("custom_preferred_start"):
			row.custom_preferred_start = f"{item.start_date} 00:00:00"
		if item.end_date and not row.get("custom_preferred_end"):
			row.custom_preferred_end = f"{item.end_date} 23:59:00"


def make_orders(plan_name, source_warehouse, wip_warehouse, fg_warehouse):
	"""Create native draft orders under plan lock; never submit or ignore permissions."""
	plan = readable("Production Plan", plan_name)
	plan.check_permission("write")
	frappe.has_permission("Work Order", "create", throw=True)
	readable("Project", plan.project)
	if plan.docstatus != 1:
		frappe.throw("Submit the production plan before creating work orders.")
	for name in (source_warehouse, wip_warehouse, fg_warehouse):
		warehouse(name, plan.company)
	if source_warehouse == wip_warehouse or fg_warehouse == wip_warehouse:
		frappe.throw("WIP must differ from source and finished goods warehouses.")
	# Native make_work_order calculates remaining ordered_qty. Lock and reload to serialize retries.
	frappe.db.get_value("Production Plan", plan.name, "name", for_update=True)
	plan.reload()
	if plan.docstatus != 1:
		frappe.throw("Submit the production plan before creating work orders.")
	before = set(
		frappe.get_list(
			"Work Order", filters={"production_plan": plan.name}, pluck="name", limit_page_length=0
		)
	)
	# MR-backed native planning does not subtract existing draft orders. Refuse repeat generation.
	if frappe.db.exists("Work Order", {"production_plan": plan.name, "docstatus": ["!=", 2]}):
		frappe.throw("This plan already has work orders. Review those orders before planning another batch.")
	plan.make_work_order()
	created = []
	for name in frappe.get_list(
		"Work Order", filters={"production_plan": plan.name}, pluck="name", limit_page_length=0
	):
		if name in before:
			continue
		wo = readable("Work Order", name)
		wo.source_warehouse = source_warehouse
		wo.wip_warehouse = wip_warehouse
		wo.fg_warehouse = fg_warehouse
		wo.skip_transfer = 0
		wo.transfer_material_against = "Work Order"
		plan_item = next((row for row in plan.po_items if row.name == wo.get("production_plan_item")), None)
		if not plan_item and wo.get("sales_order_item") and any(
			row.get("sales_order_item") == wo.sales_order_item and row.get("custom_operation_schedule_plan")
			for row in plan.po_items
		):
			frappe.throw("Cannot identify the Production Plan item for this Work Order. No Work Orders were created.")
		if plan_item and plan_item.get("custom_operation_schedule_plan"):
			if not frappe.get_meta("Work Order").has_field("custom_operation_schedule_plan"):
				frappe.throw("Update the app and run bench migrate before creating Work Orders from an operation plan.")
			wo.custom_operation_schedule_plan = plan_item.custom_operation_schedule_plan
			wo.custom_operation_source = plan_item.get("custom_operation_source") or "BOM"
			from erpnext_ui.operation_planning import validate_selected_schedule
			schedule = validate_selected_schedule(wo.custom_operation_schedule_plan, wo.project, wo.company,
				wo.sales_order, wo.sales_order_item)
			if not all(frappe.get_meta("Work Order Operation").has_field(field) for field in ("custom_preferred_start", "custom_preferred_end")):
				frappe.throw("Update the app and run bench migrate before applying planned operation dates.")
			if wo.custom_operation_source == "Operation Plan":
				sequences = None
				if frappe.db.exists("UI Direct Planning Request", {"production_plan": plan.name, "bom": wo.bom_no}):
					bom_ops = {op.operation: op for op in frappe.get_all("BOM Operation",
						filters={"parent": wo.bom_no, "parenttype": "BOM"}, fields=["operation", "sequence_id", "custom_operation_head", "fixed_time", "time_in_mins"])}
					sequences = {name: op.sequence_id for name, op in bom_ops.items()}
					for row in wo.operations:
						source = bom_ops.get(row.operation)
						# The native Work Order child has no persistent fixed_time column.
						# Restore the confirmed total only during initial direct-plan mapping.
						if source and source.fixed_time:
							row.time_in_mins = source.time_in_mins
							# WorkOrder.create_job_card schedules the full row for each batch.
							# This estimate covers one run of the entire finished quantity.
							row.batch_size = wo.qty
						if source and source.custom_operation_head:
							row.custom_operation_head = source.custom_operation_head
				apply_planned_operations(wo, schedule, sequences)
			apply_schedule_dates(wo, schedule)
		for row in wo.required_items:
			row.source_warehouse = source_warehouse
		# Clear the native planner's creation-only validation bypass flags before saving.
		wo.flags.ignore_validate = False
		wo.flags.ignore_mandatory = False
		wo.save()
		created.append(name)
	return created


def requires_manufacturing_transfer(wo):
	"""Only exempt the verified generated direct-planning placeholder.

	A company setting is mutable, so it is not proof of an existing order's
	origin. Match both its plan and BOM to the immutable creation record and
	fail closed if any required row is a real or unknown item.
	"""
	if wo.get("skip_transfer") or not wo.get("required_items"):
		return False
	if not wo.get("production_plan") or not wo.get("bom_no"):
		return True
	if not frappe.db.exists("UI Direct Planning Request", {"production_plan": wo.production_plan, "bom": wo.bom_no}):
		return True
	bom_items = frappe.get_all("BOM Item", filters={"parent": wo.bom_no}, fields=["item_code", "include_item_in_manufacturing"])
	if len(bom_items) != 1:
		return True
	placeholder = bom_items[0].get("item_code")
	if not placeholder or bom_items[0].get("include_item_in_manufacturing") not in (0, "0", None):
		return True
	if frappe.db.get_value("Item", placeholder, "is_stock_item") != 0:
		return True
	return any(row.get("item_code") != placeholder for row in wo.get("required_items"))


def transfer_requirement(work_order):
	"""Determine if this readable work order needs manufacturing transfer."""
	wo = readable("Work Order", work_order)
	return {"required": requires_manufacturing_transfer(wo)}


def prepare_transfer(work_order, qty=None):
	"""Permission-check the native stock mapper, which does not enforce source read access."""
	from erpnext.manufacturing.doctype.work_order.work_order import make_stock_entry

	wo = readable("Work Order", work_order)
	frappe.has_permission("Stock Entry", "create", throw=True)
	if wo.docstatus != 1 or wo.status in ("Stopped", "Closed", "Completed") or wo.skip_transfer:
		frappe.throw("Select a submitted active work order requiring material transfer.")
	if wo.transfer_material_against == "Job Card":
		frappe.throw("Transfer materials against the Job Card for this work order.")
	remaining = flt(wo.qty) - flt(wo.material_transferred_for_manufacturing)
	if remaining <= 0:
		frappe.throw("All planned material has already been transferred.")
	if qty is None or qty == "":
		qty = remaining
	else:
		try:
			qty = float(qty)
		except (TypeError, ValueError):
			frappe.throw("Enter a valid transfer quantity.")
		if not (0 < qty <= remaining):
			frappe.throw("Transfer quantity must be greater than zero and no more than the remaining quantity.")
	existing = frappe.get_list(
		"Stock Entry",
		filters={
			"work_order": wo.name,
			"docstatus": 0,
			"stock_entry_type": "Material Transfer for Manufacture",
		},
		fields=["name"],
		limit_page_length=1,
	)
	if existing:
		return {"existing_name": existing[0].name}
	# Return a draft for review, tracking allocation and normal Stock Entry submission.
	return make_stock_entry(wo.name, "Material Transfer for Manufacture", qty=qty)


def prepare_manufacture(work_order, qty):
	"""Create or resume a native Manufacture draft under a Work Order lock."""
	from erpnext.manufacturing.doctype.work_order.work_order import make_stock_entry

	readable("Work Order", work_order)
	frappe.has_permission("Stock Entry", "create", throw=True)
	frappe.db.get_value("Work Order", work_order, "name", for_update=True)
	wo = readable("Work Order", work_order)
	if wo.docstatus != 1 or wo.status in ("Stopped", "Closed", "Completed", "Cancelled"):
		frappe.throw("Select a submitted active work order.")
	remaining = flt(wo.qty) - flt(wo.produced_qty)
	if remaining <= 0:
		frappe.throw("All planned quantity has already been produced.")
	try:
		qty = float(qty)
	except (TypeError, ValueError):
		frappe.throw("Enter a valid production quantity.")
	if not (0 < qty <= remaining):
		frappe.throw("Production quantity must be greater than zero and no more than the remaining quantity.")
	# Include drafts the user cannot list, to prevent silently creating another.
	existing = frappe.get_all("Stock Entry", filters={"work_order": wo.name, "docstatus": 0, "purpose": "Manufacture"}, pluck="name", limit_page_length=1)
	if existing:
		entry = readable("Stock Entry", existing[0])
		return {"name": entry.name, "existing": True}
	mapped = make_stock_entry(wo.name, "Manufacture", qty=qty)
	entry = frappe.get_doc(mapped) if isinstance(mapped, dict) else mapped
	if not any(row.get("s_warehouse") and not row.get("is_finished_item") and not row.get("is_scrap_item") for row in entry.get("items") or []):
		# Only suggest transfers when the whole order is being produced for the
		# first time. Returns and prior consumption need manual reconciliation.
		prefilled = qty == remaining and not flt(wo.produced_qty) and prefill_transferred_consumption(wo, entry)
		return {"draft": entry.as_dict(), "needs_material": True, "materials_prefilled": bool(prefilled)}
	entry.insert()
	return {"name": entry.name, "existing": False}


def prefill_transferred_consumption(wo, entry):
	"""Suggest unambiguous submitted Work Order transfers for user review."""
	if not wo.get("wip_warehouse"):
		return
	stock_rows = frappe.get_all("Stock Entry", filters={"work_order": wo.name, "docstatus": 1}, fields=["name", "purpose", "is_return"], limit_page_length=0)
	if any(row.get("is_return") or row.get("purpose") in ("Manufacture", "Material Consumption for Manufacture") for row in stock_rows):
		return
	transfers = [row for row in stock_rows if row.get("purpose") == "Material Transfer for Manufacture"]
	if len(transfers) != 1:
		return
	transfer = readable("Stock Entry", transfers[0].name)
	rows = []
	for item in transfer.get("items") or []:
		if item.get("t_warehouse") != wo.wip_warehouse or not item.get("item_code") or flt(item.get("transfer_qty")) <= 0:
			continue
		serials = [s.strip() for s in (item.get("serial_no") or "").replace(",", "\n").splitlines() if s.strip()]
		batch = item.get("batch_no")
		if item.get("serial_and_batch_bundle"):
			bundle = readable("Serial and Batch Bundle", item.serial_and_batch_bundle)
			bundle_batches = {row.get("batch_no") for row in bundle.get("entries") or [] if row.get("batch_no")}
			if len(bundle_batches) > 1:
				return
			batch = batch or next(iter(bundle_batches), None)
			serials = list(dict.fromkeys(serials + [row.get("serial_no") for row in bundle.get("entries") or [] if row.get("serial_no")]))
		rows.append({"item_code": item.item_code, "item_name": item.get("item_name"), "qty": item.get("qty"),
			"uom": item.get("uom"), "stock_uom": item.get("stock_uom"), "conversion_factor": item.get("conversion_factor"),
			"s_warehouse": wo.wip_warehouse, "serial_no": "\n".join(serials), "batch_no": batch,
			"use_serial_batch_fields": 1 if serials or batch else 0})
	for row in rows:
		entry.append("items", row)
	return bool(rows)


def transfer_shortages(work_order, qty=None):
	"""Estimate shortages for the mapped transfer; submission remains authoritative."""
	from erpnext.stock.utils import get_stock_balance

	transfer = prepare_transfer(work_order, qty)
	existing_draft = transfer.get("existing_name")
	if existing_draft:
		transfer = readable("Stock Entry", existing_draft)
	totals = {}
	for row in transfer.get("items") or []:
		item = row.get("item_code")
		warehouse_name = row.get("s_warehouse")
		if not item or not warehouse_name:
			continue
		readable("Warehouse", warehouse_name)
		key = (item, warehouse_name, row.get("stock_uom") or row.get("uom") or "")
		totals[key] = totals.get(key, 0) + flt(row.get("transfer_qty") or flt(row.get("qty")) * flt(row.get("conversion_factor") or 1))
	shortages = []
	materials = []
	for (item, warehouse_name, uom), required in totals.items():
		available = flt(get_stock_balance(item, warehouse_name))
		material = {"item": item, "warehouse": warehouse_name, "uom": uom,
			"required": required, "available": available, "shortage": max(0, required - available)}
		materials.append(material)
		if required > available + 1e-9:
			shortages.append(material)
	return {"shortages": shortages, "materials": materials, "existing_draft": existing_draft}


def transfer_tracking_options(work_order, item_code, source_warehouse):
	"""Return selectable tracking numbers for a work order's source material."""
	from erpnext.stock.doctype.batch.batch import get_batch_qty

	order = readable("Work Order", work_order)
	readable("Warehouse", source_warehouse)
	item = readable("Item", item_code)
	if not any(row.get("item_code") == item_code and (row.get("source_warehouse") or order.get("source_warehouse")) == source_warehouse for row in order.get("required_items") or []):
		frappe.throw("Item and warehouse must belong to the work order.")
	batches = []
	serials = []
	if item.get("has_batch_no"):
		frappe.has_permission("Batch", "read", throw=True)
		batches = [{"name": row.get("batch_no"), "qty": row.get("qty")} for row in get_batch_qty(item_code=item_code, warehouse=source_warehouse) or [] if row.get("batch_no") and flt(row.get("qty")) > 0]
	if item.get("has_serial_no"):
		serials = frappe.get_list("Serial No", filters={"item_code": item_code, "warehouse": source_warehouse}, fields=["name", "batch_no"], limit_page_length=0, order_by="name asc")
	return {"batches": batches, "serials": serials}


def start_job(args):
	"""Start a job after its required material transfer has been reviewed."""
	from erpnext.manufacturing.doctype.job_card.job_card import make_time_log

	args = frappe._dict(frappe.parse_json(args))
	if args.status not in ("Work In Progress", "Resume Job"):
		frappe.throw("Only start and resume are supported.")
	card = readable("Job Card", args.job_card_id)
	card.check_permission("write")
	from erpnext_ui.operation_approval_rules import assert_allowed
	assert_allowed(card, "start")
	if card.status in ("Work In Progress", "Completed", "Cancelled"):
		frappe.throw("This job is already running or finished.")
	if card.work_order:
		wo = readable("Work Order", card.work_order)
		if wo.project and wo.production_plan and not wo.skip_transfer:
			readable("Project", wo.project)
			frappe.db.get_value("Work Order", wo.name, "name", for_update=True)
			wo.reload()
			if wo.docstatus != 1 or wo.status in ("Stopped", "Closed", "Completed"):
				frappe.throw("The work order must be submitted and active before starting a job.")
			if wo.transfer_material_against == "Work Order" and requires_manufacturing_transfer(wo) and flt(wo.material_transferred_for_manufacturing) <= 0:
				frappe.throw("Review and submit a Material Transfer for Manufacture before starting the job.")
	frappe.db.get_value("Job Card", card.name, "name", for_update=True)
	card.reload()
	if card.status in ("Work In Progress", "Completed", "Cancelled"):
		frappe.throw("This job is already running or finished.")
	# The native method validates operation sequence and updates time logs/status.
	return make_time_log(args)
