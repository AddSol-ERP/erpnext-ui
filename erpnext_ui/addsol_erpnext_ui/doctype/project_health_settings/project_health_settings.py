import frappe
from frappe.model.document import Document
from frappe.utils import flt, cint


class ProjectHealthSettings(Document):
	def validate(self):
		if flt(self.cost_warning_percent) < 0:
			frappe.throw("Cost warning threshold cannot be negative.")
		if flt(self.cost_critical_percent) <= flt(self.cost_warning_percent):
			frappe.throw("Cost critical threshold must be greater than the warning threshold.")
		if cint(self.schedule_warning_days) < 0:
			frappe.throw("Schedule warning threshold cannot be negative.")
		if cint(self.schedule_critical_days) <= cint(self.schedule_warning_days):
			frappe.throw("Schedule critical threshold must be greater than the warning threshold.")
		if cint(self.quality_pending_warning_count) < 1:
			frappe.throw("Pending inspection warning count must be at least 1.")
		if cint(self.quality_rejected_critical_count) < 1:
			frappe.throw("Rejected inspection critical count must be at least 1.")
