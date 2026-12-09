# Copyright (c) 2026, Addition Solutions and contributors

import frappe
from frappe import _
from frappe.model.document import Document


class OperationHead(Document):
	def validate(self):
		own_name = self.name or self.operation_head_name
		if own_name and self.parent_operation_head == own_name:
			frappe.throw(_("An Operation Head cannot be its own parent."))
