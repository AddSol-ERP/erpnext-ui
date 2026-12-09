# Copyright (c) 2026, Addition Solutions and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt



class PreDesignCost(Document):
	"""Pre-order cost estimate summarised by Cost Head (PREDESIGN_COST.md).

	Project and Sales Order are never typed in: the Shree/Start conversion of
	the linked Quotation fills them (``events.predesign_cost``). Quotation is
	written from the Quotation form's validate hook, never here.
	"""

	def before_validate(self):
		# Runs before the mandatory check, so a blank currency can still be
		# defaulted from the site instead of failing the save.
		if not self.currency:
			self.currency = frappe.defaults.get_defaults().get("currency")

	def validate(self):
		self._recalculate_totals()
		self._fetch_line_types()
		self._set_status()
		self._validate_duplicate_cost_heads()
		self._validate_quotation_link()
		self._set_revision_on_amend()

	def before_cancel(self):
		# A converted estimate is the cost baseline of a live order; cancelling
		# it would silently detach Project/Sales Order history. Runs before
		# on_cancel, so a refused cancel clears nothing.
		if self.project or self.sales_order:
			frappe.throw(
				_(
					"This PreDesign Cost is linked to Project {0} and Sales Order {1} "
					"and cannot be cancelled or amended. Remove the order links first."
				).format(frappe.bold(self.project or "-"), frappe.bold(self.sales_order or "-"))
			)
		self.status = "Cancelled"

	def on_cancel(self):
		# Back-links from an active Quotation (and any stale Project/Sales
		# Order link) would otherwise block the cancel in
		# check_no_back_links_exist() - which runs right after this hook.
		self._release_links()

	def _recalculate_totals(self):
		"""Calculate the material estimate and its margin only."""
		material = 0.0
		for row in self.get("items") or []:
			row.amount = flt(flt(row.qty) * flt(row.base_price), 2)
			material += row.amount

		self.total_cost = flt(material, 2)

		selling_price = flt(self.selling_price)
		self.margin_amount = flt(selling_price - self.total_cost, 2)
		self.margin_percent = flt((self.margin_amount / selling_price) * 100, 2) if selling_price else 0.0

	def _fetch_line_types(self):
		for row in self.get("items") or []:
			row.line_type = (
				frappe.get_cached_value("Cost Head", row.cost_head, "line_type") if row.cost_head else None
			)

	def _set_status(self):
		if self.docstatus == 2:
			self.status = "Cancelled"
		elif self.docstatus == 1:
			if self.project and self.sales_order:
				self.status = "Converted to Order"
			elif self.quotation:
				self.status = "Linked to Quotation"
			else:
				self.status = "Submitted"
		else:
			self.status = "Draft"

	def _validate_duplicate_cost_heads(self):
		if get_predesign_settings().get("allow_duplicate_cost_heads"):
			return

		seen = set()
		for row in self.get("items") or []:
			if not row.cost_head:
				continue
			if row.cost_head in seen:
				frappe.throw(
					_(
						"Cost Head {0} appears more than one time. Remove the duplicate row "
						"or enable 'Allow Duplicate Cost Heads' in PreDesign Cost Settings."
					).format(frappe.bold(row.cost_head))
				)
			seen.add(row.cost_head)

	def _validate_quotation_link(self):
		# The reverse link is written on a submitted document by the
		# Quotation validate hook (events.predesign_cost), so a draft that
		# claims a Quotation can only come from an API call or a stale copy.
		if self.quotation and not self.docstatus:
			frappe.throw(
				_(
					"Only a submitted PreDesign Cost can be linked to a Quotation. "
					"Submit {0} first, then select it on the Quotation."
				).format(frappe.bold(self.name))
			)

	def _set_revision_on_amend(self):
		if not self.amended_from:
			return
		# Re-derived on every save, so a repeated validate cannot double-bump.
		source_revision = frappe.db.get_value("PreDesign Cost", self.amended_from, "revision_no")
		self.revision_no = int(source_revision or 0) + 1

	def _release_links(self):
		quotation = self.quotation
		if quotation:
			frappe.db.set_value("PreDesign Cost", self.name, "quotation", None, update_modified=False)
			self.quotation = None
			_clear_quotation_side(quotation, self.name)

		# Stale references (a link written without the matching project/sales
		# order) would block the cancel as back-links of an active document.
		for doctype in ("Project", "Sales Order"):
			if not frappe.get_meta(doctype).has_field("predesign_cost"):
				continue
			stale = frappe.db.get_value(doctype, {"predesign_cost": self.name}, "name")
			if stale:
				frappe.db.set_value(doctype, stale, "predesign_cost", None, update_modified=False)


def get_predesign_settings():
	"""The settings record with field defaults; never throws when unset."""
	if not frappe.db.exists("DocType", "PreDesign Cost Settings"):
		return frappe._dict()
	return frappe.get_single("PreDesign Cost Settings")


def _clear_quotation_side(quotation_name, predesign_cost_name):
	"""Drop ``Quotation.predesign_cost`` when it still points at this estimate.

	Both documents are typically submitted, so only db-level writes are safe
	here; ``update_modified=False`` keeps the audit trail of the documents the
	user actually edited.
	"""
	if not frappe.get_meta("Quotation").has_field("predesign_cost"):
		return
	if frappe.db.get_value("Quotation", quotation_name, "predesign_cost") == predesign_cost_name:
		frappe.db.set_value("Quotation", quotation_name, "predesign_cost", None, update_modified=False)
