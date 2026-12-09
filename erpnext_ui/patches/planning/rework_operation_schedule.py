"""Move legacy PreDesign operation estimate rows into Operation Schedule Plans.

Rows are grouped by Operation Head. Start and End Dates remain blank because
legacy estimates contained no dates and time is no longer part of a schedule.
"""

import frappe


def execute():
	from erpnext_ui.planning_setup import create_predesign_custom_fields
	from erpnext_ui.planning_master_data import assign_operation_head_defaults, ensure_operation_heads

	ensure_operation_heads()
	create_predesign_custom_fields()
	frappe.clear_cache()
	_migrate_legacy_head_masters()
	_migrate_legacy_operation_heads()
	_migrate_legacy_schedules()
	_hide_legacy_operation_fields()
	assign_operation_head_defaults()


def _migrate_legacy_head_masters():
	for doctype in ("Operation Cost Head", "Operation Schedule Head"):
		if not frappe.db.exists("DocType", doctype):
			continue
		for old in frappe.get_all(doctype, fields=["name", "sort_order"]):
			if frappe.db.exists("Operation Head", old.name):
				continue
			frappe.get_doc({"doctype": "Operation Head", "operation_head_name": old.name, "sort_order": old.sort_order or 0}).insert(ignore_permissions=True)


def _migrate_legacy_operation_heads():
	for doctype in ("Operation", "BOM Operation", "Work Order Operation"):
		meta = frappe.get_meta(doctype, cached=True)
		if not meta.has_field("custom_operation_head"):
			continue
		legacy_fields = [f for f in ("custom_operation_cost_head", "custom_operation_schedule_head") if meta.has_field(f)]
		if not legacy_fields:
			continue
		filters = {}
		if doctype == "Work Order Operation":
			draft_work_orders = frappe.get_all("Work Order", filters={"docstatus": 0}, pluck="name")
			if not draft_work_orders:
				continue
			filters = {"parenttype": "Work Order", "parent": ("in", tuple(draft_work_orders))}
		for row in frappe.get_all(doctype, filters=filters, fields=["name", "custom_operation_head", *legacy_fields]):
			if row.custom_operation_head:
				continue
			value = next((row.get(field) for field in legacy_fields if row.get(field)), None)
			if value and frappe.db.exists("Operation Head", value):
				frappe.db.set_value(doctype, row.name, "custom_operation_head", value, update_modified=False)


def _migrate_legacy_schedules():
	if not frappe.db.exists("DocType", "PreDesign Operation Estimate"):
		return
	for parent in frappe.get_all("PreDesign Cost", fields=["name", "docstatus", "customer", "quotation", "sales_order", "project"]):
		if parent.docstatus == 2 or frappe.db.exists("Operation Schedule Plan", {"predesign_cost": parent.name}):
			continue
		legacy_rows = frappe.get_all(
			"PreDesign Operation Estimate",
			filters={"parent": parent.name, "parenttype": "PreDesign Cost", "parentfield": "operations"},
			fields=["operation_cost_head", "operation_schedule_head"], order_by="idx asc",
		)
		heads = list(dict.fromkeys(row.operation_cost_head or row.operation_schedule_head for row in legacy_rows if row.operation_cost_head or row.operation_schedule_head))
		if not heads:
			continue
		plan = frappe.new_doc("Operation Schedule Plan")
		plan.customer = parent.customer
		plan.company = frappe.db.get_value("Project", parent.project, "company") if parent.project else None
		plan.company = plan.company or frappe.defaults.get_user_default("Company") or frappe.defaults.get_defaults().get("company")
		plan.project, plan.quotation, plan.sales_order, plan.predesign_cost = parent.project, parent.quotation, parent.sales_order, parent.name
		for head in heads:
			plan.append("schedule_items", {"operation_head": head})
		plan.flags.allow_legacy_blank_dates = True
		plan.insert(ignore_permissions=True, ignore_mandatory=True)


def _hide_legacy_operation_fields():
	for fieldname in ("custom_operation_cost_head", "custom_operation_schedule_head"):
		for cf in frappe.get_all("Custom Field", filters={"fieldname": fieldname, "dt": ("in", ("Operation", "BOM Operation", "Work Order Operation"))}, fields=["name", "hidden", "read_only", "in_list_view"]):
			if not (cf.hidden and cf.read_only and not cf.in_list_view):
				frappe.db.set_value(
					"Custom Field", cf.name,
					{"hidden": 1, "read_only": 1, "in_list_view": 0},
					update_modified=False,
				)
