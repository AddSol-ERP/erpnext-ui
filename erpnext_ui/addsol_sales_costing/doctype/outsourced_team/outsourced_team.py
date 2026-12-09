import frappe
from frappe import _
from frappe.model.document import Document


class OutsourcedTeam(Document):
	def validate(self):
		if self.supplier and not frappe.db.exists("Supplier", self.supplier):
			frappe.throw(_("Select an existing Supplier."))
		previous = self.get_doc_before_save()
		supplier_changed = not previous or previous.supplier != self.supplier
		if supplier_changed and self.supplier and frappe.get_meta("Supplier").has_field("disabled"):
			if frappe.db.get_value("Supplier", self.supplier, "disabled"):
				frappe.throw(_("Inactive Supplier {0} cannot be used for an Outsourced Team.").format(self.supplier))
		if self.supplier:
			existing = frappe.db.exists(
				"Outsourced Team",
				{"supplier": self.supplier, "team_name": self.team_name, "name": ("!=", self.name or "")},
			)
			if existing:
				frappe.throw(_("Team Name {0} already exists for Supplier {1}.").format(self.team_name, self.supplier))

	def on_trash(self):
		if (
			frappe.db.exists("Operation Schedule Plan Resource", {"outsourced_team": self.name})
			or frappe.db.exists("Plan-Level Resource Assignment", {"outsourced_team": self.name})
		):
			frappe.throw(
				_("Outsourced Team {0} is used by a planning assignment and cannot be deleted.").format(self.team_name)
			)
