import frappe
from frappe import _
from frappe.model.document import Document


class ResourceType(Document):
	def validate(self):
		if self.resource_source not in ("Employee", "Workstation", "Outsourced Team"):
			frappe.throw(_("Select a supported Resource Source."))
		if not self.assignment_scope:
			self.assignment_scope = "Operation-Level"
		if self.assignment_scope not in ("Operation-Level", "Plan-Level", "Both"):
			frappe.throw(_("Select a supported Assignment Scope."))

	def on_trash(self):
		if (
			frappe.db.exists("Operation Schedule Plan Resource", {"resource_type": self.name})
			or frappe.db.exists("Plan-Level Resource Assignment", {"resource_type": self.name})
		):
			frappe.throw(_("Resource Type {0} is used by a planning assignment and cannot be deleted.").format(self.name))
