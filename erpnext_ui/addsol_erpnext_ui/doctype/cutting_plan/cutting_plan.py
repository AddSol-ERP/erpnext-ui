"""Draft cutting plans: no time logs, reservations or stock movements."""

import math

import frappe
from frappe.model.document import Document


def piece_count(value):
	"""Accept form values only when they represent a positive whole piece count."""
	try:
		count = float(value)
	except (TypeError, ValueError, OverflowError):
		frappe.throw("The number of pieces must be a positive whole number.")
	if not math.isfinite(count) or count <= 0 or not count.is_integer():
		frappe.throw("The number of pieces must be a positive whole number.")
	return int(count)


class CuttingPlan(Document):
	def validate(self):
		if self.is_new():
			if not frappe.flags.get("cutting_plan_attachment_create"):
				frappe.throw("Attach a document before saving this cutting plan.")
		else:
			frappe.db.get_value("Cutting Plan", self.name, "name", for_update=True)
			if not frappe.db.exists("File", {"attached_to_doctype": "Cutting Plan", "attached_to_name": self.name, "is_folder": 0}):
				frappe.throw("Attach a document before saving this cutting plan.")
		frappe.get_doc("Company", self.company).check_permission("read")
		old = self.get_doc_before_save()
		if old and frappe.db.exists("DocType", "Cutting Work Session") and frappe.db.exists("Cutting Work Session", {"cutting_plan": self.name, "status": "In Progress"}):
			if old.company != self.company or old.source_serial_no != self.source_serial_no or old.cutting_warehouse != self.cutting_warehouse or {row.job_card for row in old.job_cards} != {row.job_card for row in self.job_cards}:
				frappe.throw("Stop the cutting session before changing its source or job cards.")
		if old and (old.source_serial_no != self.source_serial_no or old.company != self.company or old.cutting_warehouse != self.cutting_warehouse):
			if frappe.get_meta("Material Request").has_field("custom_cutting_plan") and frappe.db.exists("Material Request", {"custom_cutting_plan": self.name, "docstatus": ["!=", 2]}):
				frappe.throw("Cancel the source material request before changing the source, company or cutting warehouse.")
		if self.cutting_warehouse:
			warehouse = frappe.get_doc("Warehouse", self.cutting_warehouse)
			warehouse.check_permission("read")
			if warehouse.company != self.company or warehouse.is_group or warehouse.disabled:
				frappe.throw("Select an active cutting warehouse in the plan company.")
		if self.source_serial_no:
			serial = frappe.get_doc("Serial No", self.source_serial_no)
			serial.check_permission("read")
			if not serial.warehouse:
				frappe.throw("The source serial is not in a warehouse.")
			warehouse = frappe.get_doc("Warehouse", serial.warehouse)
			warehouse.check_permission("read")
			if warehouse.company != self.company:
				frappe.throw("The source warehouse must belong to the plan company.")
			frappe.get_doc("Item", serial.item_code).check_permission("read")
		selected = {}
		if not self.job_cards:
			frappe.throw("Select at least one job card.")
		for row in self.job_cards:
			if not row.job_card or row.job_card in selected:
				frappe.throw("Select each job card only once.")
			card = frappe.get_doc("Job Card", row.job_card)
			card.check_permission("read")
			if not card.get("custom_cutting_required") or card.docstatus == 2 or card.status in ("Completed", "Cancelled"):
				frappe.throw(f"Job card {row.job_card} is not eligible for cutting.")
			if card.company != self.company:
				frappe.throw(f"Job card {row.job_card} belongs to a different company.")
			order_name = card.get("work_order")
			project = card.get("project")
			if order_name:
				order = frappe.get_doc("Work Order", order_name)
				order.check_permission("read")
				if order.company != self.company or (project and order.project and project != order.project):
					frappe.throw(f"Job card {row.job_card} has inconsistent work order or project details.")
				project = project or order.project
			row.work_order = order_name
			row.project = project
			selected[row.job_card] = (order_name, project)
		for row in self.pieces:
			if row.piece_type not in ("Assigned", "Offcut") or row.shape not in ("Rectangle", "Circle"):
				frappe.throw("Select a valid piece use and shape.")
			if row.piece_type == "Assigned" and row.job_card not in selected:
				frappe.throw("Each assigned piece must name a selected job card.")
			if row.piece_type == "Offcut" and row.job_card:
				frappe.throw("An offcut cannot have a destination job card.")
			row.work_order, row.project = selected.get(row.job_card, (None, None))
			row.quantity = piece_count(row.quantity)
			dimensions = (row.diameter_mm,) if row.shape == "Circle" else (row.length_mm, row.width_mm)
			if any(not math.isfinite(float(value or 0)) or float(value or 0) <= 0 for value in dimensions):
				frappe.throw("Enter positive dimensions for every piece.")
		self.estimate_pieces()

	def estimate_pieces(self):
		"""Estimate using the source snapshot; physical nesting is not inferred."""
		for field in ("pricing_uom", "source_pricing_qty", "planned_pricing_qty", "remaining_pricing_qty", "planned_weight_kg", "estimate_note"):
			self.set(field, None)
		for row in self.pieces:
			for field in ("estimated_pricing_qty", "estimated_weight_kg", "estimated_value"):
				row.set(field, None)
		if not self.source_serial_no:
			return

		from erpnext_ui import cutting_estimation as cutting

		try:
			details = cutting.source_details(self)
		except ValueError as error:
			frappe.throw(str(error))
		self.estimate_note = details.get("note") or ""
		snapshot = details.get("pricing_snapshot")
		if not snapshot:
			return
		# A historical serial may carry a pricing rule that does not describe
		# dimensions. It cannot price pieces, but should not block the plan.
		rule = snapshot.get("rule") or {}
		if rule.get("formula_mode") != "Direct Entry" and not cutting.dimension_symbols(rule):
			for row in self.pieces:
				length = row.diameter_mm if row.shape == "Circle" else row.length_mm
				width = row.diameter_mm if row.shape == "Circle" else row.width_mm
				if not cutting.fits(float(length), float(width), details["length_mm"], details["width_mm"]):
					frappe.throw("A planned piece does not fit within the source dimensions.")
			self.estimate_note = " ".join(filter(None, [self.estimate_note, "Piece estimates are unavailable: the pricing rule must identify length and width parameters in millimetres."]))
			return
		quantities, weight = [], 0.0
		for row in self.pieces:
			length = row.diameter_mm if row.shape == "Circle" else row.length_mm
			width = row.diameter_mm if row.shape == "Circle" else row.width_mm
			if not cutting.fits(float(length), float(width), details["length_mm"], details["width_mm"]):
				frappe.throw("A planned piece does not fit within the source dimensions.")
			piece = frappe._dict({"shape": row.shape, "length_mm": row.length_mm, "width_mm": row.width_mm,
				"diameter_mm": row.diameter_mm, "pricing_qty": row.measured_pricing_qty})
			try:
				estimate = cutting.compute_piece(piece, details)
			except ValueError as error:
				frappe.throw(str(error))
			row.estimated_pricing_qty = estimate["pricing_qty"]
			row.estimated_weight_kg = estimate["weight_kg"]
			row.estimated_value = estimate["value"]
			count = piece_count(row.quantity)
			quantities.append(estimate["pricing_qty"] * count)
			weight += (estimate["weight_kg"] or 0) * count
		try:
			balance = cutting.pricing_totals(snapshot, quantities, self.scrap_pricing_qty)
		except ValueError as error:
			frappe.throw(str(error))
		if balance["overage"] > 0:
			frappe.throw("The planned pieces and scrap exceed the source quantity in its pricing UOM.")
		if details.get("weight") and weight > float(details["weight"]) + cutting.OVERAGE_TOLERANCE:
			frappe.throw("The estimated piece weight exceeds the source weight.")
		self.pricing_uom = balance["pricing_uom"]
		self.source_pricing_qty = balance["source_pricing_qty"]
		self.planned_pricing_qty = balance["planned"]
		self.remaining_pricing_qty = balance["remaining"]
		self.planned_weight_kg = round(weight, 6) if details.get("weight") else None
