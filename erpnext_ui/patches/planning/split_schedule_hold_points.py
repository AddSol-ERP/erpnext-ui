"""Move legacy schedule choices into their stage-specific fields."""
import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
from erpnext_ui.patches.planning.sync_schedule_item_approval import execute as sync_schedule_item


def execute():
	sync_schedule_item()
	create_custom_fields({"BOM Operation": [
		{"fieldname": "custom_before_start_template", "label": "Before Start Hold Point", "fieldtype": "Link", "options": "UI Operation Approval Template", "insert_after": "custom_approval_template"},
		{"fieldname": "custom_after_work_template", "label": "After Work Hold Point", "fieldtype": "Link", "options": "UI Operation Approval Template", "insert_after": "custom_before_start_template"},
	]})
	rows = frappe.db.sql("""SELECT i.name, i.approval_template, i.before_start_template, i.after_work_template,
		t.approval_point FROM `tabOperation Schedule Plan Item` i
		LEFT JOIN `tabUI Operation Approval Template` t ON t.name = i.approval_template
		WHERE IFNULL(i.approval_template, '') != ''""", as_dict=True)
	for row in rows:
		field = {"Before Start": "before_start_template", "After Work": "after_work_template"}.get(row.approval_point)
		if not field or (row.get(field) and row.get(field) != row.approval_template):
			frappe.throw(f"Cannot migrate hold point on schedule row {row.name}; resolve its template or conflicting selection first.")
	for row in rows:
		field = "before_start_template" if row.approval_point == "Before Start" else "after_work_template"
		frappe.db.set_value("Operation Schedule Plan Item", row.name, {field: row.approval_template, "approval_template": None}, update_modified=False)
	# Only routing rows are migrated: existing BOMs and their snapshots remain intact.
	routing_rows = frappe.db.sql("""SELECT i.name, i.custom_approval_template, i.custom_before_start_template, i.custom_after_work_template,
		t.approval_point FROM `tabBOM Operation` i LEFT JOIN `tabUI Operation Approval Template` t ON t.name = i.custom_approval_template
		WHERE i.parenttype = 'Routing' AND IFNULL(i.custom_approval_template, '') != ''""", as_dict=True)
	for row in routing_rows:
		field = {"Before Start": "custom_before_start_template", "After Work": "custom_after_work_template"}.get(row.approval_point)
		if not field or (row.get(field) and row.get(field) != row.custom_approval_template):
			frappe.throw(f"Cannot migrate hold point on routing row {row.name}; resolve its template or conflicting selection first.")
	for row in routing_rows:
		field = "custom_before_start_template" if row.approval_point == "Before Start" else "custom_after_work_template"
		frappe.db.set_value("BOM Operation", row.name, {field: row.custom_approval_template, "custom_approval_template": None}, update_modified=False)
