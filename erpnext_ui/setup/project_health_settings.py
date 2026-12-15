"""Create default project health thresholds without overwriting admin choices."""

import frappe


def setup_project_health_settings():
	if not frappe.db.exists("DocType", "Project Health Settings"):
		return

	settings = frappe.get_single("Project Health Settings")
	if settings.is_new():
		settings.save(ignore_permissions=True)
