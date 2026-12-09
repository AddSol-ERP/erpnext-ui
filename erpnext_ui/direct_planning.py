"""Create a direct-planning BOM and production plan using native documents."""

import hashlib
import json
import math
import uuid

import frappe


def prepare_bom(project, production_item):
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
	item = frappe.get_doc("Item", production_item)
	item.check_permission("read")
	if item.disabled or item.has_variants or not item.is_stock_item or not item.stock_uom:
		frappe.throw("Select an enabled finished stock item without variants.")
	if item.name == placeholder.name:
		frappe.throw("The placeholder item cannot be the finished item.")
	currency = frappe.get_cached_value("Company", company, "default_currency")
	if not currency:
		frappe.throw("Set a default currency on the project company.")
	if settings.routing:
		frappe.get_doc("Routing", settings.routing).check_permission("read")
	bom = frappe.new_doc("BOM")
	bom.update({"project": project_doc.name, "company": company, "item": item.name,
		"uom": item.stock_uom, "quantity": 1, "currency": currency, "is_active": 1,
		"is_default": 0, "with_operations": int(bool(settings.routing)),
		"routing": settings.routing or None, "rm_cost_as_per": "Valuation Rate"})
	bom.append("items", {"item_code": placeholder.name, "qty": 1, "uom": placeholder.stock_uom,
		"stock_uom": placeholder.stock_uom, "conversion_factor": 1, "rate": 0,
		"do_not_explode": 1, "include_item_in_manufacturing": 0})
	return bom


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
	if row.get("include_item_in_manufacturing") or row.get("bom_no"):
		frappe.throw("The generated BOM placeholder cannot be transferred or use a child BOM.")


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


def create_documents(project, production_item, quantity, source_warehouse, fg_warehouse, planned_start, sales_order=None, sales_order_item=None):
	"""Create a BOM and plan in the caller's request transaction.

	The caller must authorize the source line and handle idempotency. A failure
	must propagate so Frappe rolls back both documents.
	"""
	frappe.has_permission("Production Plan", "create", throw=True)
	frappe.has_permission("BOM", "submit", throw=True)
	bom = prepare_bom(project, production_item)
	expected_item = bom.get("items")[0].get("item_code")
	bom.insert()
	validate_placeholder(bom, expected_item)
	bom.submit()
	validate_placeholder(bom, expected_item)
	plan = prepare_plan(project, bom.name, quantity, source_warehouse, fg_warehouse, planned_start)
	if sales_order and sales_order_item:
		plan.append("sales_orders", {"sales_order": sales_order})
		plan.po_items[0].sales_order = sales_order
		plan.po_items[0].sales_order_item = sales_order_item
	plan.insert()
	return plan


@frappe.whitelist(allow_guest=False, methods=["POST"])
def create_direct_plan(project, sales_order, sales_order_item, quantity, source_warehouse, fg_warehouse, planned_start, request_key):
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
	payload = [project, sales_order, sales_order_item, qty, source_warehouse, fg_warehouse, planned_start]
	digest = hashlib.sha256(json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()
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
	stock_qty = float(row.stock_qty or 0)
	if not math.isfinite(stock_qty) or qty > stock_qty:
		frappe.throw("Production quantity must not exceed the sales order item quantity in stock UOM.")
	if not planned_start:
		frappe.throw("Enter a planned start date.")
	warehouse(source_warehouse, project_doc.company)
	warehouse(fg_warehouse, project_doc.company)
	plan = create_documents(project, row.item_code, qty, source_warehouse, fg_warehouse, planned_start, order.name, row.name)
	# Internal idempotency record: permissions on the project, source, BOM and plan
	# are checked above; this bookkeeping DocType is not writable by clients.
	frappe.get_doc({"doctype": "UI Direct Planning Request", "request_key": key, "project": project,
		"requested_by": frappe.session.user, "payload_hash": digest, "bom": plan.po_items[0].bom_no,
		"production_plan": plan.name}).insert(ignore_permissions=True)
	return {"name": plan.name}
