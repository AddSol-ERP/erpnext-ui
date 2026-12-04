"""Immutable record of a source-material handover."""

import frappe
from frappe.model.document import Document


class CuttingSourceReceipt(Document):
	def validate(self):
		if not self.is_new() or not self.flags.get("cutting_receipt_action"):
			frappe.throw("Cutting source receipts can only be created through the receipt action.")

	def on_trash(self):
		frappe.throw("Cutting source receipts cannot be deleted.")
