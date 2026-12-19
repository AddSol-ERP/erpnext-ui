"""Generic cutting estimates do not require the NL custom app."""

import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


class Row(dict):
	__getattr__ = dict.get
	__setattr__ = dict.__setitem__
	def check_permission(self, permission):
		if self.get("denied"):
			raise PermissionError(permission)


frappe = types.ModuleType("frappe")
frappe.whitelist = lambda **kwargs: lambda fn: fn
frappe.get_doc = Mock()
frappe.parse_json = Mock()
frappe.has_permission = Mock(return_value=True)
frappe.PermissionError = PermissionError
frappe.throw = lambda message, *args: (_ for _ in ()).throw((args[0] if args else ValueError)(message))
utils = types.ModuleType("frappe.utils")
utils.nowdate = lambda: "2026-12-04"
utils.nowtime = lambda: "10:00:00"
pricing = types.ModuleType("erpnext_ui.uom_pricing")
pricing.get_item_pricing = Mock()
pricing.calculate_chargeable_quantity = lambda rule, params: params["L"] * params["W"]
stock = types.ModuleType("erpnext.stock.utils")
stock.get_incoming_rate = Mock(return_value=200)
modules = {"frappe": frappe, "frappe.utils": utils, "erpnext_ui.uom_pricing": pricing, "erpnext.stock.utils": stock}
spec = importlib.util.spec_from_file_location("cutting_estimation_test", Path(__file__).resolve().parents[1] / "erpnext_ui/cutting_estimation.py")
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, modules):
	spec.loader.exec_module(module)


class CuttingEstimationTests(unittest.TestCase):
	def setUp(self):
		pricing.get_item_pricing.reset_mock()
		self.serial = Row(name="S1", item_code="ITEM", warehouse="WH", batch_no=None)
		self.item = Row(name="ITEM")
		frappe.get_doc.side_effect = lambda dt, name: self.serial if dt == "Serial No" else self.item
		self.rule = {"formula_mode": "Formula", "params": [{"symbol": "L", "data_source": "custom_length_mm"}, {"symbol": "W", "data_source": "custom_width_mm"}]}
		pricing.get_item_pricing.return_value = {"enabled": True, "rule": self.rule, "params_by_symbol": {"L": 100, "W": 100}, "pricing_uom": "Kg"}
		self.plan = Row(source_serial_no="S1", source_length_mm=100, source_width_mm=100, source_weight_kg=10)
		self.patcher = patch.dict(sys.modules, modules)
		self.patcher.start()
		self.addCleanup(self.patcher.stop)

	def test_generic_source_rule_and_piece_estimate(self):
		details = module.source_details(self.plan)
		piece = Row(shape="Rectangle", length_mm=50, width_mm=50, diameter_mm=None)
		estimate = module.compute_piece(piece, details)
		self.assertEqual(estimate["pricing_qty"], 2500)
		self.assertEqual(estimate["weight_kg"], 2.5)
		self.assertEqual(estimate["value"], 50)

	def test_dynamic_rule_dimensions_without_item_field_mappings(self):
		rule = {"formula_mode": "Formula", "params": [{"symbol": "l", "label": "Length", "uom": "mm"}, {"symbol": "w", "label": "Width", "uom": "mm"}, {"symbol": "t", "label": "Thickness"}]}
		pricing.get_item_pricing.return_value = {"enabled": True, "rule": rule, "params_by_symbol": {"l": 6000, "w": 2500, "t": 40}, "pricing_uom": "Kg"}
		self.plan.source_length_mm = 6000
		self.plan.source_width_mm = 2500
		with patch.object(module, "calculate_chargeable_quantity", side_effect=lambda rule, p: p["l"] * p["w"] * p["t"] * 0.785 / 100000):
			details = module.source_details(self.plan)
			self.assertEqual(details["pricing_snapshot"]["quantity"], 4710)
			piece = module.compute_piece(Row(shape="Rectangle", length_mm=3000, width_mm=2500), details)
			self.assertEqual(piece["pricing_qty"], 2355)

	def test_ambiguous_dimensions_and_other_units_are_not_guessed(self):
		self.assertEqual(module.dimension_symbols({"params": [{"symbol": "x", "is_dimension": 1}, {"symbol": "y", "is_dimension": 1}]}), {})
		self.assertEqual(module.dimension_symbols({"params": [{"symbol": "l", "uom": "m"}, {"symbol": "w", "uom": "m"}]}), {})

	def test_missing_rule_leaves_explicit_unavailable_note(self):
		pricing.get_item_pricing.return_value = {"enabled": False}
		self.assertIn("No enabled", module.source_details(self.plan)["note"])

	def test_existing_serial_snapshot_works_without_nl_app(self):
		self.serial.custom_offcut_pricing_snapshot = "legacy"
		frappe.parse_json.return_value = {"rule": self.rule, "params_by_symbol": {"L": 100, "W": 100}, "quantity": 10, "pricing_uom": "Kg"}
		details = module.source_details(self.plan)
		self.assertEqual(details["pricing_snapshot"]["quantity"], 10)
		self.assertEqual(details["pricing_snapshot"]["cost_per_uom"], 20)
		pricing.get_item_pricing.assert_not_called()

	def test_source_details_use_permitted_serial_snapshot_and_warehouse(self):
		self.serial.custom_offcut_pricing_snapshot = "legacy"
		self.serial.custom_weight_kg = 12
		frappe.parse_json.return_value = {"rule": self.rule, "params_by_symbol": {"L": 200, "W": 150}}
		warehouse = Row(company="C1")
		frappe.get_doc.side_effect = lambda dt, name: {"Serial No": self.serial, "Item": self.item, "Warehouse": warehouse}[dt]
		details = module.get_cutting_source_details("S1")
		self.assertEqual((details["company"], details["length_mm"], details["width_mm"], details["weight_kg"]), ("C1", 200, 150, 12))
		self.serial.denied = True
		with self.assertRaises(PermissionError):
			module.get_cutting_source_details("S1")

	def test_direct_entry_requires_source_and_piece_measurement(self):
		pricing.get_item_pricing.return_value = {"enabled": True, "rule": {"formula_mode": "Direct Entry"}, "pricing_uom": "Kg"}
		self.assertIn("Direct Entry", module.source_details(self.plan)["note"])
		self.plan.source_measured_pricing_qty = 10
		details = module.source_details(self.plan)
		with self.assertRaisesRegex(ValueError, "measured"):
			module.compute_piece(Row(shape="Rectangle", length_mm=50, width_mm=50), details)


if __name__ == "__main__":
	unittest.main()
