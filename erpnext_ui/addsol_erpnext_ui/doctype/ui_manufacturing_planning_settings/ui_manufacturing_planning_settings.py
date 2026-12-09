"""Company-specific manufacturing planning configuration."""

import frappe
from frappe.model.document import Document


class UIManufacturingPlanningSettings(Document):
	def validate(self):
		if self.planning_mode not in ("BOM-based", "Direct planning"):
			frappe.throw("Select a valid manufacturing planning mode.")
		if self.planning_mode == "Direct planning":
			if not self.placeholder_item or not self.placeholder_uom:
				frappe.throw("Select a placeholder item and its stock UOM.")
			item = frappe.get_doc("Item", self.placeholder_item)
			item.check_permission("read")
			if item.disabled or item.is_stock_item or item.has_variants:
				frappe.throw("Select an enabled non-stock placeholder item without variants.")
			if self.placeholder_uom != item.stock_uom:
				frappe.throw("The placeholder UOM must match the item's stock UOM.")
