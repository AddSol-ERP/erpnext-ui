"""Company-specific manufacturing planning configuration."""

import frappe
from frappe.model.document import Document


class UIManufacturingPlanningSettings(Document):
	def validate(self):
		# A read-only field alone cannot prevent API callers from selecting a mode
		# whose generated-BOM and stock-accounting workflow is not yet available.
		if self.planning_mode and self.planning_mode != "BOM-based":
			frappe.throw("Direct planning is not yet available.")
