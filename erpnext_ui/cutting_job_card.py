"""Read planned cutting pieces assigned to a Job Card."""

import frappe


@frappe.whitelist()
def get_planned_pieces(job_card):
	card = frappe.get_doc("Job Card", job_card)
	card.check_permission("read")
	if not frappe.db.exists("DocType", "Cutting Plan Piece"):
		return []

	# Child tables have no independent permissions. Use their parent names only
	# to find the plans, then apply Frappe's document-level list permissions.
	pieces = frappe.get_all(
		"Cutting Plan Piece",
		filters={"parenttype": "Cutting Plan", "parentfield": "pieces", "job_card": job_card, "piece_type": "Assigned"},
		fields=["name", "parent", "shape", "length_mm", "width_mm", "diameter_mm", "quantity", "estimated_pricing_qty", "estimated_weight_kg"],
		order_by="idx asc",
		limit_page_length=0,
	)
	parents = list({piece.parent for piece in pieces})
	if not parents:
		return []
	plans = frappe.get_list(
		"Cutting Plan", filters={"name": ["in", parents]},
		fields=["name", "source_serial_no", "cutting_warehouse", "pricing_uom"], limit_page_length=0,
	)
	allowed = {plan.name: plan for plan in plans if frappe.has_permission("Cutting Plan", "read", doc=plan.name)}
	return [{**piece, "plan": allowed[piece.parent]} for piece in pieces if piece.parent in allowed]
