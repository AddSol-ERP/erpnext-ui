"""Session records may only be changed by the authorized session actions."""

import frappe
from frappe.model.document import Document


class CuttingWorkSession(Document):
	def validate(self):
		if not self.flags.get("cutting_session_action"):
			frappe.throw("Cutting sessions can only be changed through the session actions.")

	def on_trash(self):
		frappe.throw("Cutting sessions cannot be deleted.")
