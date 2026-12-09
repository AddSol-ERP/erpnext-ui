# Copyright (c) 2026, Addition Solutions and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document


class CostHead(Document):
	"""Grouping master for PreDesign Cost / BOM / PO / PI cost comparison."""

	def validate(self):
		own_name = self.name or self.cost_head_name
		if self.parent_cost_head and self.parent_cost_head == own_name:
			frappe.throw(_("A Cost Head cannot be its own parent."))
