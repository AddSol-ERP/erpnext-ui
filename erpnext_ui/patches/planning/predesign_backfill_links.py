"""One-off: write PreDesign Cost links onto existing Projects / Sales Orders.

The match runs through ``Quotation.custom_project`` + ``Quotation.predesign_cost``
- the exact pair the Shree/Start button writes - so it is reliable and needs
no guessing. Fills blank fields only; re-running is a no-op.

post_model_sync patches run *before* the ``after_migrate`` hook that creates
the custom fields, so the field creators are re-run first (idempotent).
"""

import frappe


def execute():
	if not frappe.db.exists("DocType", "PreDesign Cost"):
		return

	from erpnext_ui.planning_events.predesign_cost import _refresh_status, _resolve_sales_order
	from erpnext_ui.planning_setup import create_predesign_custom_fields

	create_predesign_custom_fields()

	if not (
		frappe.get_meta("Quotation").has_field("predesign_cost")
		and frappe.get_meta("Quotation").has_field("custom_project")
	):
		return

	quotations = frappe.get_all(
		"Quotation",
		filters={"predesign_cost": ("!=", ""), "custom_project": ("!=", "")},
		fields=["name as quotation", "predesign_cost", "custom_project as project"],
	)

	for quotation in quotations:
		_predesign_cost = quotation.predesign_cost
		project = quotation.project
		sales_order = _resolve_sales_order(project)

		_fill("PreDesign Cost", _predesign_cost, {"project": project}, sales_order)
		_fill("Project", project, {"predesign_cost": _predesign_cost})
		if sales_order:
			_fill("Sales Order", sales_order, {"predesign_cost": _predesign_cost})

		if frappe.db.get_value("PreDesign Cost", _predesign_cost, "project"):
			_refresh_status(_predesign_cost)


def _fill(doctype, name, values, sales_order=None):
	"""Set only the blank fields of ``name``; never overwrite an existing link."""
	if not name or not frappe.db.exists(doctype, name):
		return
	if not frappe.get_meta(doctype).has_field(next(iter(values))):
		return

	fields = list(values)
	if doctype == "PreDesign Cost" and sales_order:
		fields.append("sales_order")

	existing = frappe.db.get_value(doctype, name, fields, as_dict=True)
	if not existing:
		return

	to_set = {field: value for field, value in values.items() if not existing.get(field)}
	if doctype == "PreDesign Cost" and sales_order and not existing.get("sales_order"):
		to_set["sales_order"] = sales_order

	if to_set:
		frappe.db.set_value(doctype, name, to_set, update_modified=False)
