"""Point extracted Script Report records to their new app module."""

import frappe


REPORTS = (
	"Items Without Cost Head",
	"PreDesign Cost Variance",
	"PreDesign Cost Variance Summary",
	"Operation Cost and Schedule",
	"Operation Cost Schedule Summary",
	"Operation Head Backfill",
)


def execute():
	for report_name in REPORTS:
		if frappe.db.exists("Report", report_name):
			frappe.db.set_value("Report", report_name, "module", "Addsol Sales Costing", update_modified=False)
