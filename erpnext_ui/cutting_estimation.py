"""Cutting estimates using ERP UI pricing rules and optional serial snapshots."""

import math
from decimal import ROUND_HALF_UP, Decimal

import frappe
from frappe.utils import nowdate, nowtime

from erpnext_ui.uom_pricing import calculate_chargeable_quantity, get_item_pricing

OVERAGE_TOLERANCE = 0.001


def dimension_symbols(rule):
	"""Resolve explicitly named length/width axes without guessing parameter order."""
	axes = {"length": [], "width": []}
	for parameter in rule.get("params") or []:
		names = {str(parameter.get(key) or "").strip().lower() for key in ("symbol", "label", "data_source")}
		matches = [axis for axis, aliases in (("length", {"l", "length", "length mm", "length (mm)", "custom_length_mm"}),
			("width", {"w", "width", "width mm", "width (mm)", "custom_width_mm"})) if names & aliases]
		if len(matches) != 1 or not parameter.get("symbol"):
			continue
		unit = str(parameter.get("uom") or "").strip().lower()
		if unit and unit not in ("mm", "millimeter", "millimeters", "millimetre", "millimetres"):
			continue
		axes[matches[0]].append(parameter["symbol"])
	if any(len(symbols) != 1 for symbols in axes.values()) or axes["length"][0] == axes["width"][0]:
		return {}
	return {axis: symbols[0] for axis, symbols in axes.items()}


@frappe.whitelist(allow_guest=False)
def get_cutting_source_details(serial_name):
	"""Return permitted source dimensions and warehouse context for a plan."""
	if not (frappe.has_permission("Cutting Plan", "create") or frappe.has_permission("Cutting Plan", "write")):
		frappe.throw("You do not have permission to create or edit cutting plans.", frappe.PermissionError)
	serial = frappe.get_doc("Serial No", serial_name)
	serial.check_permission("read")
	item = frappe.get_doc("Item", serial.item_code)
	item.check_permission("read")
	company = None
	if serial.warehouse:
		warehouse = frappe.get_doc("Warehouse", serial.warehouse)
		warehouse.check_permission("read")
		company = warehouse.company
	dimensions = {}
	if serial.get("custom_offcut_pricing_snapshot"):
		snapshot = frappe.parse_json(serial.get("custom_offcut_pricing_snapshot"))
	else:
		pricing = get_item_pricing(item.name, "buying")
		snapshot = {"rule": pricing.get("rule") or {}, "params_by_symbol": pricing.get("params_by_symbol") or {}}
	for axis, symbol in dimension_symbols(snapshot.get("rule") or {}).items():
		dimensions[axis] = (snapshot.get("params_by_symbol") or {}).get(symbol)
	return {"item_code": item.name, "item_name": item.item_name, "warehouse": serial.warehouse,
		"company": company, "length_mm": dimensions.get("length") or item.get("custom_length_mm"),
		"width_mm": dimensions.get("width") or item.get("custom_width_mm"), "weight_kg": serial.get("custom_weight_kg")}


def rounded(value, precision):
	return float(Decimal(str(value)).quantize(Decimal("1").scaleb(-precision), rounding=ROUND_HALF_UP))


def positive(value, message):
	try:
		number = float(value)
	except (TypeError, ValueError):
		raise ValueError(message) from None
	if not math.isfinite(number) or number <= 0:
		raise ValueError(message)
	return number


def fits(length, width, source_length, source_width):
	return (length <= source_length and width <= source_width) or (length <= source_width and width <= source_length)


def source_details(plan):
	"""Read optional historical serial snapshot or resolve the current Item rule."""
	from erpnext.stock.utils import get_incoming_rate

	serial = frappe.get_doc("Serial No", plan.source_serial_no)
	item = frappe.get_doc("Item", serial.item_code)
	if serial.get("status") and serial.status != "Active":
		raise ValueError("The source serial is not active.")
	length = float(plan.get("source_length_mm") or 0)
	width = float(plan.get("source_width_mm") or 0)
	weight = float(plan.get("source_weight_kg") or serial.get("custom_weight_kg") or 0)
	if any(not math.isfinite(value) or value < 0 for value in (length, width, weight)):
		raise ValueError("Source dimensions and weight must be finite and non-negative.")
	snapshot = frappe.parse_json(serial.get("custom_offcut_pricing_snapshot")) if serial.get("custom_offcut_pricing_snapshot") else None
	uses_current_rule = not bool(snapshot)
	if not snapshot:
		pricing = get_item_pricing(item.name, "buying")
		if not pricing.get("enabled") or not pricing.get("rule"):
			return {"note": "No enabled pricing UOM rule is configured for the source item."}
		rule = pricing["rule"]
		params = dict(pricing.get("params_by_symbol") or {})
		axes = dimension_symbols(rule)
		if axes and length > 0 and width > 0:
			params[axes["length"]] = length
			params[axes["width"]] = width
		measured = plan.get("source_measured_pricing_qty")
		if not measured and rule.get("formula_mode") == "Direct Entry":
			return {"note": "Enter the source quantity in the pricing UOM for Direct Entry."}
		quantity = positive(measured or calculate_chargeable_quantity(rule, params), "Source quantity must be positive.")
		snapshot = {"rule": rule, "params_by_symbol": params, "quantity": quantity, "pricing_uom": pricing["pricing_uom"]}
	axes = dimension_symbols(snapshot.get("rule") or {})
	if axes:
		length = length or float((snapshot.get("params_by_symbol") or {}).get(axes["length"]) or 0)
		width = width or float((snapshot.get("params_by_symbol") or {}).get(axes["width"]) or 0)
	length = length or float(item.get("custom_length_mm") or 0)
	width = width or float(item.get("custom_width_mm") or 0)
	if any(not math.isfinite(value) or value < 0 for value in (length, width)):
		raise ValueError("Source dimensions and weight must be finite and non-negative.")
	if length <= 0 or width <= 0:
		return {"note": "Enter source length and width in millimetres to estimate pieces."}
	quantity = positive(snapshot.get("quantity"), "Source pricing quantity must be positive.")
	value = get_incoming_rate({"item_code": item.name, "warehouse": serial.warehouse, "serial_no": serial.name,
		"batch_no": serial.get("batch_no"), "qty": -1, "posting_date": nowdate(), "posting_time": nowtime()},
		raise_error_if_no_rate=False, fallbacks=False)
	if value is None or not math.isfinite(float(value)) or float(value) < 0:
		return {"note": "The source serial's inventory value is unavailable."}
	notes = []
	if uses_current_rule:
		notes.append("Estimates use the current Item pricing rule; no serial snapshot was available.")
	if not weight:
		notes.append("Source weight is missing; physical weight estimates are unavailable.")
	return {"pricing_snapshot": {**snapshot, "cost_per_uom": float(value) / quantity},
		"length_mm": length, "width_mm": width, "weight": weight, "note": " ".join(notes)}


def piece_quantity(snapshot, row):
	rule = snapshot["rule"]
	if rule.get("formula_mode") == "Direct Entry":
		return positive(row.get("pricing_qty"), "Enter the measured pricing quantity for each piece.")
	params = dict(snapshot.get("params_by_symbol") or {})
	circle = row.get("shape") == "Circle"
	axes = dimension_symbols(rule)
	if not axes:
		raise ValueError("The pricing rule must identify length and width parameters in millimetres to estimate pieces.")
	for axis, value in (("length", row.get("diameter_mm") if circle else row.get("length_mm")), ("width", row.get("diameter_mm") if circle else row.get("width_mm"))):
		params[axes[axis]] = positive(value, "Piece dimensions must be positive.")
	baseline = positive(calculate_chargeable_quantity(rule, snapshot.get("params_by_symbol") or {}), "Source formula quantity must be positive.")
	result = calculate_chargeable_quantity(rule, params) * positive(snapshot["quantity"], "Source quantity missing.") / baseline
	if circle:
		rectangular = calculate_chargeable_quantity(rule, params)
		for symbol in axes.values():
			changed = dict(params)
			changed[symbol] *= 2
			if not math.isclose(calculate_chargeable_quantity(rule, changed), rectangular * 2, rel_tol=1e-9):
				raise ValueError("Circular pieces require an area-proportional formula or Direct Entry.")
		result *= math.pi / 4
	return positive(result, "Piece pricing quantity must be positive.")


def compute_piece(row, details):
	snapshot = details["pricing_snapshot"]
	quantity = rounded(piece_quantity(snapshot, row), 6)
	length = float(row.diameter_mm if row.shape == "Circle" else row.length_mm)
	width = float(row.diameter_mm if row.shape == "Circle" else row.width_mm)
	area = length * width * (math.pi / 4 if row.shape == "Circle" else 1)
	weight = rounded(details["weight"] * area / (details["length_mm"] * details["width_mm"]), 3) if details["weight"] else None
	return {"pricing_qty": quantity, "weight_kg": weight, "value": rounded(quantity * snapshot["cost_per_uom"], 2)}


def pricing_totals(snapshot, quantities, scrap):
	source = positive(snapshot.get("quantity"), "Source chargeable quantity missing.")
	scrap = float(scrap or 0)
	if not math.isfinite(scrap) or scrap < 0:
		raise ValueError("Scrap quantity must be non-negative and finite.")
	planned = sum(quantities)
	return {"pricing_uom": snapshot["pricing_uom"], "source_pricing_qty": source,
		"planned": rounded(planned, 6), "remaining": max(rounded(source - planned - scrap, 6), 0),
		"overage": max(rounded(planned + scrap - source, 6), 0)}
