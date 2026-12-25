"""Show existing MTC and Heat fields once, preserving future administrator choices."""

import frappe


def execute():
	from erpnext_ui.quality_inspection import get_field_catalog, sync_field_catalog

	settings, changed = sync_field_catalog()
	names = {field["fieldname"] for field in get_field_catalog() if field["trace_key"]}
	for row in settings.get("additional_fields", []):
		if row.fieldname in names and not row.enabled:
			row.enabled = 1
			changed = True
	if changed:
		settings.save(ignore_permissions=True)
