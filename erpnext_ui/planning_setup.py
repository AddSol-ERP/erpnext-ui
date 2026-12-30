import frappe

from erpnext_ui.planning_master_data import (
	assign_operation_head_defaults,
	ensure_cost_heads,
	ensure_operation_heads,
)


def setup_after_install():
	ensure_operation_schedule_metadata()
	create_predesign_custom_fields()
	ensure_cost_heads()
	ensure_default_cost_head_setting()
	ensure_operation_heads()
	ensure_resource_type_assignment_scopes()
	hide_legacy_sales_costing_workspace()
	# Runs on every migrate. Blank Operation head fields only, so re-running
	# never replaces a mapping the site has maintained itself.
	assign_operation_head_defaults()


def ensure_operation_schedule_metadata():
	"""Repair schedule metadata overwritten by another app's schema sync.

	Planning was moved from another app that may still be installed. Its older
	DocType files can be synchronized after our pre-schema patches. Check again
	after all schema and fixture synchronization, without importing unchanged
	metadata on every migrate.
	"""
	def valid(doctype, name, options):
		if not frappe.db.exists("DocType", doctype):
			return False
		field = frappe.get_meta(doctype, cached=False).get_field(name)
		return bool(field and field.fieldtype == "Link" and field.options == options and not field.hidden
			and frappe.db.has_column(doctype, name))

	parent = "Operation Schedule Plan"
	production_item = frappe.get_meta(parent, cached=False).get_field("sales_order_item")
	if not valid(parent, "sales_order_item", "Sales Order Item") or not production_item or production_item.label != "Production Item" or not valid(parent, "routing", "Routing"):
		from erpnext_ui.patches.planning.sync_schedule_sales_line import execute
		execute()
	child = "Operation Schedule Plan Item"
	child_meta = frappe.get_meta(child, cached=False)
	hold_point = child_meta.get_field("approval_template")
	if not all(valid(child, field, "UI Operation Approval Template") for field in ("approval_template", "before_start_template", "after_work_template")) or not hold_point or hold_point.label != "Hold Point" or child_meta.get_field("chp"):
		from erpnext_ui.patches.planning.remove_schedule_chp_field import execute
		execute()


def ensure_resource_type_assignment_scopes():
	"""Keep pre-scope Resource Types available for their existing operation assignments."""
	if not frappe.db.exists("DocType", "Resource Type") or not frappe.get_meta("Resource Type").has_field(
		"assignment_scope"
	):
		return

	frappe.db.sql(
		"""
		UPDATE `tabResource Type`
		SET assignment_scope = %s
		WHERE IFNULL(assignment_scope, '') = ''
		""",
		("Operation-Level",),
	)


def hide_legacy_sales_costing_workspace():
	"""Hide the obsolete workspace so Planning owns module navigation and breadcrumbs."""
	if not frappe.db.exists("Workspace", "Sales Costing"):
		return

	workspace = frappe.db.get_value(
		"Workspace", "Sales Costing", ["module", "parent_page", "is_hidden"], as_dict=True
	)
	if (
		not workspace
		or workspace.module != "Addsol Sales Costing"
		or workspace.parent_page != "Selling"
		or workspace.is_hidden
	):
		return

	frappe.db.set_value(
		"Workspace",
		"Sales Costing",
		{"is_hidden": 1, "public": 0},
		update_modified=False,
	)
	frappe.clear_cache()


def ensure_default_cost_head_setting():
	"""Set the starter Cost Head after it exists, without replacing site choices."""
	default_cost_head = "Other / Unclassified"
	if not frappe.db.exists("Cost Head", default_cost_head):
		return

	settings = frappe.get_single("PreDesign Cost Settings")
	if settings.default_cost_head:
		return

	settings.default_cost_head = default_cost_head
	settings.save(ignore_permissions=True)


def create_predesign_custom_fields():
	"""Create costing links and Item Cost Head without replacing existing values."""
	fields = [
		{
			"dt": "Item",
			"fieldname": "cost_head",
			"label": "Cost Head",
			"fieldtype": "Link",
			"options": "Cost Head",
			"insert_after": "item_group",
			"in_list_view": 1,
			"in_standard_filter": 1,
			"description": "Cost Head used by the PreDesign / BOM / PO / PI variance reports.",
		},
		{
			"dt": "Quotation",
			"fieldname": "predesign_cost",
			"label": "PreDesign Cost",
			"fieldtype": "Link",
			"options": "PreDesign Cost",
			"insert_after": (
				"custom_project" if frappe.get_meta("Quotation").has_field("custom_project") else "order_type"
			),
			"description": "Pre-order cost estimate linked to this Quotation (submitted documents only).",
		},
		{
			"dt": "Sales Order",
			"fieldname": "predesign_cost",
			"label": "PreDesign Cost",
			"fieldtype": "Link",
			"options": "PreDesign Cost",
			"insert_after": "project",
			"read_only": 1,
			"description": "Filled automatically when the Quotation is converted by the Shree/Start button.",
		},
		{
			"dt": "Project",
			"fieldname": "predesign_cost",
			"label": "PreDesign Cost",
			"fieldtype": "Link",
			"options": "PreDesign Cost",
			"insert_after": "sales_order",
			"read_only": 1,
			"description": "Filled automatically when the Quotation is converted by the Shree/Start button.",
		},
		# --- Operation defaults -------------------------------------------
		# One head classifies an operation in both estimates and reports.
		# The ``custom_`` prefix keeps them clear of fields ERPNext may add.
		{
			"dt": "Operation",
			"fieldname": "custom_operation_head",
			"label": "Operation Head",
			"fieldtype": "Link",
			"options": "Operation Head",
			"insert_after": "description",
			"in_list_view": 1,
			"description": "Default group for this operation in estimates and actual reports.",
		},
		{
			"dt": "Operation",
			"fieldname": "custom_budget_rate",
			"label": "Budget Rate / Hour",
			"fieldtype": "Currency",
			"insert_after": "custom_operation_head",
			"description": "Company currency per hour used by operation estimates. Seeded blank - a rate is a reviewed migration, never an automatic overwrite. When blank, reports fall back to the Workstation hour_rate at read time and label the row.",
		},
		# --- Routing / BOM operation rows --------------------------------
		# Routing.operations and BOM.operations are the same child DocType
		# (BOM Operation), so one set of fields covers both. Values here
		# override the Operation master for that BOM.
		{
			"dt": "BOM Operation",
			"fieldname": "custom_operation_head",
			"label": "Operation Head",
			"fieldtype": "Link",
			"options": "Operation Head",
			"insert_after": "workstation_type",
			"description": "Head this BOM / Routing row uses. Blank inherits the Operation master.",
		},
		{
			"dt": "BOM Operation",
			"fieldname": "custom_budget_rate",
			"label": "Budget Rate / Hour",
			"fieldtype": "Currency",
			"options": "currency",
			"insert_after": "custom_operation_head",
			"description": (
				"Company currency per hour used for planning, independent of hour_rate "
				"(the Workstation rate). Blank falls back to the Operation master, "
				"then to this row's hour_rate."
			),
		},
		{
			"dt": "BOM Operation",
			"fieldname": "custom_operation_percent",
			"label": "Operational Progress (%)",
			"fieldtype": "Int",
			"insert_after": "custom_after_work_template",
			"description": "Operational progress contributed when this operation's Job Card is finished.",
		},
		{
			"dt": "BOM Operation",
			"fieldname": "custom_finance_percent",
			"label": "Financial Progress (%)",
			"fieldtype": "Int",
			"insert_after": "custom_operation_percent",
			"description": "Financial progress contributed when this operation's Job Card is finished.",
		},
		# --- Work Order operation snapshots ------------------------------
		# Written once while the Work Order is still a draft so a later edit
		# to the Routing, BOM or Operation cannot rewrite history.
		{
			"dt": "Work Order Operation",
			"fieldname": "custom_operation_head",
			"label": "Operation Head",
			"fieldtype": "Link",
			"options": "Operation Head",
			"insert_after": "workstation_type",
			"description": "Snapshot of the Operation Head when this Work Order was prepared.",
		},
		{
			"dt": "Work Order Operation",
			"fieldname": "custom_budget_rate",
			"label": "Budget Rate / Hour",
			"fieldtype": "Currency",
			"options": "Company:company:default_currency",
			"insert_after": "custom_operation_head",
			"description": "Snapshot of the budget rate (company currency) when this Work Order was prepared.",
		},
		{
			"dt": "Work Order Operation",
			"fieldname": "custom_operation_percent",
			"label": "Operational Progress (%)",
			"fieldtype": "Int",
			"insert_after": "custom_budget_rate",
			"read_only": 1,
			"description": "Snapshot of operational progress weight from the source Routing / BOM.",
		},
		{
			"dt": "Work Order Operation",
			"fieldname": "custom_finance_percent",
			"label": "Financial Progress (%)",
			"fieldtype": "Int",
			"insert_after": "custom_operation_percent",
			"read_only": 1,
			"description": "Snapshot of financial progress weight from the source Routing / BOM.",
		},
	]

	for field in fields:
		existing = frappe.db.get_value(
			"Custom Field", {"dt": field["dt"], "fieldname": field["fieldname"]}, "name"
		)
		if existing:
			if field["dt"] == "BOM Operation" and field["fieldname"] in (
				"custom_operation_percent",
				"custom_finance_percent",
			):
				frappe.db.set_value(
					"Custom Field", existing, "insert_after", field["insert_after"], update_modified=False
				)
			continue
		frappe.get_doc(
			{
				"doctype": "Custom Field",
				"module": "Addsol Sales Costing",
				**field,
			}
		).insert(ignore_permissions=True)

	for doctype in {field["dt"] for field in fields}:
		frappe.clear_cache(doctype=doctype)
