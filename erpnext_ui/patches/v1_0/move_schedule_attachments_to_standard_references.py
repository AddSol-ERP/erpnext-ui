import frappe


def execute():
	"""Preserve files if an earlier deployment used the temporary custom field."""
	if not frappe.db.has_column("File", "ui_schedule_item"):
		return
	frappe.db.sql("""
		UPDATE `tabFile` file
		INNER JOIN `tabOperation Schedule Plan Item` item
			ON item.name = file.ui_schedule_item AND item.parent = file.attached_to_name
			AND item.parenttype = 'Operation Schedule Plan' AND item.parentfield = 'schedule_items'
		SET file.attached_to_doctype = 'Operation Schedule Plan Item', file.attached_to_name = item.name
		WHERE file.attached_to_doctype = 'Operation Schedule Plan'
	""")
