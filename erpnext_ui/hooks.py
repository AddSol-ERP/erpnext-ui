app_name = "erpnext_ui"
app_title = "Addsol Erpnext UI"
app_publisher = "info@aitspl.com"
app_description = "This app build to show customize ui"
app_email = "info@aitspl.com"
app_license = "mit"

# Apps
# ------------------

required_apps = []

# Each item in the list will be shown as an app in the apps page
add_to_apps_screen = [
	{
		"name": "erpnext_ui",
		"logo": "/assets/erpnext_ui/erp_ui/logo.png",
		"title": "Addsol UI",
		"route": "/addsol_ui",
		"has_permission": "erpnext_ui.api.has_app_permission",
	}
]

# Boot session — sets home_page for role-based redirect to custom UI
boot_session = "erpnext_ui.api.boot_session"

# Includes in <head>
# ------------------

# include js, css files in header of desk.html
# app_include_css = "/assets/erpnext_ui/css/erpnext_ui.css"
app_include_js = ["/assets/erpnext_ui/js/addsol_ui_nav.js", "/assets/erpnext_ui/js/uom_pricing_desk.js"]

# include js, css files in header of web template
# web_include_css = "/assets/erpnext_ui/css/erpnext_ui.css"
# web_include_js = "/assets/erpnext_ui/js/erpnext_ui.js"

# include custom scss in every website theme (without file extension ".scss")
# website_theme_scss = "erpnext_ui/public/scss/website"

# include js, css files in header of web form
# webform_include_js = {"doctype": "public/js/doctype.js"}
# webform_include_css = {"doctype": "public/css/doctype.css"}

# include js in page
# page_js = {"page" : "public/js/file.js"}

# include js in doctype views
doctype_js = {
    "Routing": "public/js/routing_approval_fields.js",
    "BOM": "public/js/operation_approval_desk.js",
    "Work Order": "public/js/operation_approval_desk.js",
    "Job Card": "public/js/job_card_approval_desk.js",
    "Supplier Quotation": "public/js/supplier_quotation_desk.js",
    "Item": "public/js/item_uom_pricing.js",
    "Quotation": "public/js/quotation_costing.js",
    "Sales Order": "public/js/sales_order_costing.js",
    "Project": "public/js/project_costing.js",
    "PreDesign Cost": "public/js/predesign_cost.js",
    "Operation Schedule Plan": "public/js/operation_schedule_plan.js",
}
# doctype_list_js = {"doctype" : "public/js/doctype_list.js"}
# doctype_tree_js = {"doctype" : "public/js/doctype_tree.js"}
# doctype_calendar_js = {"doctype" : "public/js/doctype_calendar.js"}

# Svg Icons
# ------------------
# include app icons in desk
# app_include_icons = "erpnext_ui/public/icons.svg"

# Home Pages
# ----------

# application home page (will override Website Settings)
# home_page = "login"

# website user home page (by Role)
# role_home_page = {
# 	"Role": "home_page"
# }

# Generators
# ----------

# automatically create page for each record of this doctype
# website_generators = ["Web Page"]

# Jinja
# ----------

jinja = {
	"methods": [
		"erpnext_ui.print_dimensions.pricing_dimensions",
		"erpnext_ui.print_dimensions.item_pricing_dimensions",
	]
}

# add methods and filters to jinja environment
# jinja = {
# 	"methods": "erpnext_ui.utils.jinja_methods",
# 	"filters": "erpnext_ui.utils.jinja_filters"
# }

# Installation
# ------------

after_install = "erpnext_ui.planning_setup.setup_after_install"
# before_install = "erpnext_ui.install.before_install"
# after_install = "erpnext_ui.install.after_install"

# Uninstallation
# ------------

# before_uninstall = "erpnext_ui.uninstall.before_uninstall"
# after_uninstall = "erpnext_ui.uninstall.after_uninstall"

# Integration Setup
# ------------------
# To set up dependencies/integrations with other apps
# Name of the app being installed is passed as an argument

# before_app_install = "erpnext_ui.utils.before_app_install"
# after_app_install = "erpnext_ui.utils.after_app_install"

# Integration Cleanup
# -------------------
# To clean up dependencies/integrations with other apps
# Name of the app being uninstalled is passed as an argument

# before_app_uninstall = "erpnext_ui.utils.before_app_uninstall"
# after_app_uninstall = "erpnext_ui.utils.after_app_uninstall"

# Desk Notifications
# ------------------
# See frappe.core.notifications.get_notification_config

# notification_config = "erpnext_ui.notifications.get_notification_config"

# Permissions
# -----------
# Permissions evaluated in scripted ways

# permission_query_conditions = {
# 	"Event": "frappe.desk.doctype.event.event.get_permission_query_conditions",
# }
#
# has_permission = {
# 	"Event": "frappe.desk.doctype.event.event.has_permission",
# }

# DocType Class
# ---------------
# Override standard doctype classes

# override_doctype_class = {
# 	"ToDo": "custom_app.overrides.CustomToDo"
# }

# Document Events
# ---------------
# Hook on document methods and events

# Quality Inspection's `inspected_by` default is the literal string "user",
# which is not a User id, so a direct REST insert dies in `_validate_links` with
# `LinkValidationError: Could not find Inspected By: user`.
#
# This is an `override_doctype_class` and NOT a `doc_events` hook on purpose.
# `Document.insert` calls `_validate_links()` at document.py:302, ahead of both
# `before_insert` (303) and `run_before_save_methods` (309) -- and
# `before_validate` does not run at all on create, since it is gated on
# `_action in ("save", "submit")`. So no hook can run early enough. Overriding
# `insert` can. See erpnext_ui/overrides.py for the full account.
# Notification also uses a class override: its `send()` is reached only after
# Frappe has matched the configured event and condition, avoiding a second,
# divergent notification-rule evaluator for task creation.
override_doctype_class = {
	"Activity Log": "erpnext_ui.job_card_activity.RetainedActivityLog",
	"Notification": "erpnext_ui.notification_todos.NotificationWithTodos",
	"BOM": "erpnext_ui.bom_costing.UomPricingBOM",
	"Work Order": "erpnext_ui.work_order_scheduling.PreferredScheduleWorkOrder",
	"Job Card": "erpnext_ui.operation_approval.ApprovalJobCard",
	"Quality Inspection": "erpnext_ui.overrides.QualityInspection",
	"Purchase Receipt": "erpnext_ui.overrides.UomPricingPurchaseReceipt",
	"Purchase Invoice": "erpnext_ui.overrides.UomPricingPurchaseInvoice",
	"Purchase Order": "erpnext_ui.overrides.UomPricingPurchaseOrder",
	"Supplier Quotation": "erpnext_ui.overrides.UomPricingSupplierQuotation",
	"Quotation": "erpnext_ui.overrides.UomPricingSalesQuotation",
	"Sales Order": "erpnext_ui.overrides.UomPricingSalesOrder",
	"Delivery Note": "erpnext_ui.overrides.UomPricingDeliveryNote",
	"Sales Invoice": "erpnext_ui.overrides.UomPricingSalesInvoice",
	"POS Invoice": "erpnext_ui.overrides.UomPricingPOSInvoice",
	"Material Request": "erpnext_ui.overrides.UomPricingMaterialRequest",
}

# Suppress ERPNext's standard footer for emails sent by our supplier quotation
# response flow; the hook checks a private header and leaves all other mail alone.
make_email_body_message = "erpnext_ui.email_hooks.remove_erpnext_footer_from_supplier_quotation_email"

# Scheduled Tasks
# ---------------

# scheduler_events = {
# 	"all": [
# 		"erpnext_ui.tasks.all"
# 	],
# 	"daily": [
# 		"erpnext_ui.tasks.daily"
# 	],
# 	"hourly": [
# 		"erpnext_ui.tasks.hourly"
# 	],
# 	"weekly": [
# 		"erpnext_ui.tasks.weekly"
# 	],
# 	"monthly": [
# 		"erpnext_ui.tasks.monthly"
# 	],
# }

# Testing
# -------

# before_tests = "erpnext_ui.install.before_tests"

# Overriding Methods
# ------------------------------
#
# override_whitelisted_methods = {
# 	"frappe.desk.doctype.event.event.get_events": "erpnext_ui.event.get_events"
# }
#
# each overriding function accepts a `data` argument;
# generated from the base implementation of the doctype dashboard,
# along with any modifications made in other Frappe apps
# override_doctype_dashboards = {
# 	"Task": "erpnext_ui.task.get_dashboard_data"
# }

# exempt linked doctypes from being automatically cancelled
#
# auto_cancel_exempted_doctypes = ["Auto Repeat"]

# Ignore links to specified DocTypes when deleting documents
# -----------------------------------------------------------

# ignore_links_on_delete = ["Communication", "ToDo"]

# Request Events
# ----------------
# before_request = ["erpnext_ui.utils.before_request"]
# after_request = ["erpnext_ui.utils.after_request"]

# Job Events
# ----------
# before_job = ["erpnext_ui.utils.before_job"]
# after_job = ["erpnext_ui.utils.after_job"]

# User Data Protection
# --------------------

# user_data_fields = [
# 	{
# 		"doctype": "{doctype_1}",
# 		"filter_by": "{filter_by}",
# 		"redact_fields": ["{field_1}", "{field_2}"],
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_2}",
# 		"filter_by": "{filter_by}",
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_3}",
# 		"strict": False,
# 	},
# 	{
# 		"doctype": "{doctype_4}"
# 	}
# ]

# Authentication and authorization
# --------------------------------

# auth_hooks = [
# 	"erpnext_ui.auth.validate"
# ]

# Automatically update python controller files with type annotations for this app.
# export_python_type_annotations = True

# default_log_clearing_doctypes = {
# 	"Logging DocType Name": 30  # days to retain logs
# }

after_sync = [
	"erpnext_ui.patches.v1_0.add_store_issue_recipient.execute",
	"erpnext_ui.patches.v1_0.add_store_work_order_reference.execute",
	"erpnext_ui.patches.v1_0.add_uom_pricing_estimate_fields.execute",
	"erpnext_ui.patches.v1_0.add_pricing_dimensions.execute",
	"erpnext_ui.setup.uom_pricing_layout.execute",
]

after_migrate = [
	"erpnext_ui.setup.qc_transfer.setup_qc_transfer_fields",
	"erpnext_ui.planning_setup.setup_after_install",
	"erpnext_ui.setup.todo.setup_todo_fields",
	"erpnext_ui.setup.notification_todos.setup_notification_todo_fields",
	"erpnext_ui.setup.uom_pricing_layout.execute",
	"erpnext_ui.setup.workflows.setup_workflows",
	"erpnext_ui.setup.attachment_settings.setup_attachment_settings",
	"erpnext_ui.setup.supplier_quotation.setup_supplier_quotation_settings",
	"erpnext_ui.setup.quotation_evaluation.setup_quotation_evaluation",
	"erpnext_ui.setup.quality_inspection_settings.setup_quality_inspection_settings",
	"erpnext_ui.setup.project_health_settings.setup_project_health_settings",
]

scheduler_events = {
	"daily": [
		"erpnext_ui.supplier_quotation.expire_supplier_quotation_invitations",
	],
}


# Generate once before naming, then reassert before insert validation completes.
doc_events = {
    "Operation Schedule Plan": {"before_validate": "erpnext_ui.schedule_uniqueness.validate_active_schedule"},
    "Production Plan": {"validate": "erpnext_ui.production_pending.validate_sales_order_quantities"},
    "Quotation": {
        "validate": "erpnext_ui.planning_events.predesign_cost.sync_predesign_cost_link",
        "on_cancel": "erpnext_ui.planning_events.predesign_cost.clear_predesign_link",
        "on_trash": "erpnext_ui.planning_events.predesign_cost.clear_predesign_link",
    },
    "BOM": {
        "before_validate": "erpnext_ui.direct_planning.normalize_generated_placeholder",
        "validate": [
            "erpnext_ui.planning_events.predesign_cost.enforce_cost_head_on_purchase",
            "erpnext_ui.planning_events.operations.sync_bom_operation_heads",
        ],
    },
    "Material Request": {
        "validate": "erpnext_ui.planning_events.predesign_cost.enforce_cost_head_on_purchase",
    },
    "Purchase Order": {
        "validate": "erpnext_ui.planning_events.predesign_cost.enforce_cost_head_on_purchase",
    },
    "Routing": {
        "validate": "erpnext_ui.planning_events.operations.sync_routing_operation_heads",
    },
    "Work Order": {
        "validate": "erpnext_ui.planning_events.operations.sync_work_order_operation_snapshots",
    },
	"Notification Log": {"after_insert": "erpnext_ui.notification_inbox.publish_inbox_event"},
	"Operation": {"validate": "erpnext_ui.operation_approval_rules.validate_operation"},
	"Quality Inspection": {"validate": "erpnext_ui.qc_transfer.validate_inspection_link", "before_submit": "erpnext_ui.quality_inspection.validate_incoming_duplicate", "before_update_after_submit": "erpnext_ui.qc_transfer.validate_inspection_link"},
	"Stock Entry": {"before_validate": ["erpnext_ui.qc_transfer.validate_stock_entry", "erpnext_ui.cutting_request.validate_source_transfer"], "validate": ["erpnext_ui.store_issue.validate_direct_issue", "erpnext_ui.store_issue.validate_stock_entry_context"]},
	"Item": {
		"before_naming": "erpnext_ui.item_naming.apply_item_code",
		"autoname": "erpnext_ui.item_naming.apply_item_code",
		"validate": "erpnext_ui.item_naming.apply_item_code",
	}
}

# A saved comparison is readable only while its source documents remain readable.
has_permission = {
	"UI Operation Approval Event": "erpnext_ui.addsol_erpnext_ui.doctype.ui_operation_approval_event.ui_operation_approval_event.has_permission",
	"UI Quotation Evaluation": "erpnext_ui.addsol_erpnext_ui.doctype.ui_quotation_evaluation.ui_quotation_evaluation.has_permission",
	"UI Quotation AI Request": "erpnext_ui.addsol_erpnext_ui.doctype.ui_quotation_evaluation.ui_quotation_evaluation.has_permission",
}

permission_query_conditions = {
	"UI Operation Approval Event": "erpnext_ui.addsol_erpnext_ui.doctype.ui_operation_approval_event.ui_operation_approval_event.permission_query_conditions",
	"UI Quotation Evaluation": "erpnext_ui.addsol_erpnext_ui.doctype.ui_quotation_evaluation.ui_quotation_evaluation.permission_query_conditions",
	"UI Quotation AI Request": "erpnext_ui.addsol_erpnext_ui.doctype.ui_quotation_evaluation.ui_quotation_evaluation.ai_request_query_conditions",
}
