# Copyright (c) 2026, Addition Solutions and contributors
# For license information, please see license.txt

from frappe import _, throw
from frappe.model.document import Document


class OperationCostHead(Document):
	"""Cost grouping for operation estimates (winding labor, machine time, ...).

	Mirrors ``Cost Head`` so the report's grouping and filter behaviour is
	identical. There is no ``line_type``: operation lines are never material.
	"""

	def validate(self):
		own_name = self.name or self.operation_cost_head_name
		if own_name and self.parent_operation_cost_head == own_name:
			throw(_("An Operation Cost Head cannot be its own parent."))
