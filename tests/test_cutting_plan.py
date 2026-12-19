"""Cutting-plan validation without a running Frappe site."""

import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


class Row(dict):
	__getattr__ = dict.get
	__setattr__ = dict.__setitem__
	def set(self, key, value):
		self[key] = value


frappe = types.ModuleType("frappe")
frappe.throw = lambda message: (_ for _ in ()).throw(ValueError(message))
frappe.get_doc = Mock()
frappe._dict = Row
frappe.flags = Row(cutting_plan_attachment_create=True)
frappe.db = Mock()
frappe.db.exists.return_value = True
document = types.ModuleType("frappe.model.document")


class Document(Row):
	def is_new(self):
		return not bool(self.get("name"))

	def get_doc_before_save(self):
		return None


document.Document = Document
path = Path(__file__).resolve().parents[1] / "erpnext_ui/addsol_erpnext_ui/doctype/cutting_plan/cutting_plan.py"
spec = importlib.util.spec_from_file_location("cutting_plan_under_test", path)
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe, "frappe.model.document": document}):
	spec.loader.exec_module(module)


class CuttingPlanTests(unittest.TestCase):
	def setUp(self):
		frappe.flags.cutting_plan_attachment_create = True
		frappe.db.exists.return_value = True
		self.card = Row(name="JC1", company="C1", custom_cutting_required=1, status="Open", docstatus=0)
		self.card.check_permission = Mock()
		company = Row(check_permission=Mock())
		frappe.get_doc.side_effect = lambda doctype, name: {"Company": company, "Job Card": self.card}[doctype]
		self.plan = module.CuttingPlan(company="C1", source_serial_no="", job_cards=[Row(job_card="JC1")], pieces=[])

	def test_attachment_is_required_for_new_and_existing_plans(self):
		frappe.flags.cutting_plan_attachment_create = False
		with self.assertRaisesRegex(ValueError, "Attach a document"):
			self.plan.validate()
		self.plan.name = "CP1"
		frappe.db.exists.return_value = False
		with self.assertRaisesRegex(ValueError, "Attach a document"):
			self.plan.validate()

	def test_piece_count_requires_positive_whole_number(self):
		self.plan.pieces = [Row(piece_type="Assigned", job_card="JC1", shape="Rectangle", length_mm=100, width_mm=50, quantity="2")]
		self.plan.validate()
		self.assertEqual(self.plan.pieces[0].quantity, 2)
		for value in ("1.5", "invalid", "0", "-1", "NaN", "Infinity", None):
			with self.subTest(value=value), self.assertRaisesRegex(ValueError, "positive whole number"):
				self.plan.pieces[0].quantity = value
				self.plan.validate()

	def test_assigned_pieces_must_reference_selected_job(self):
		self.plan.pieces = [Row(piece_type="Assigned", job_card="OTHER", shape="Rectangle", length_mm=100, width_mm=50, quantity=1)]
		with self.assertRaisesRegex(ValueError, "selected job card"):
			self.plan.validate()

	def test_reusable_offcut_and_assigned_pieces_can_be_planned(self):
		self.plan.pieces = [Row(piece_type="Assigned", job_card="JC1", shape="Rectangle", length_mm=100, width_mm=50, quantity=2), Row(piece_type="Offcut", job_card="", shape="Circle", diameter_mm=40, quantity=1)]
		self.plan.validate()
		self.card.check_permission.assert_called_with("read")

	def test_job_and_piece_context_are_derived_from_authorized_records(self):
		self.card.work_order = "WO1"
		self.card.project = "P1"
		order = Row(company="C1", project="P1", check_permission=Mock())
		company = Row(check_permission=Mock())
		frappe.get_doc.side_effect = lambda doctype, name: {"Company": company, "Job Card": self.card, "Work Order": order}[doctype]
		self.plan.job_cards[0].work_order = "FORGED"
		self.plan.pieces = [Row(piece_type="Assigned", job_card="JC1", project="OTHER", shape="Rectangle", length_mm=100, width_mm=50, quantity=1)]
		self.plan.validate()
		self.assertEqual((self.plan.job_cards[0].work_order, self.plan.job_cards[0].project), ("WO1", "P1"))
		self.assertEqual((self.plan.pieces[0].work_order, self.plan.pieces[0].project), ("WO1", "P1"))
		order.check_permission.assert_called_with("read")

	def test_completed_or_unmarked_card_is_rejected(self):
		for field, value in (("status", "Completed"), ("custom_cutting_required", 0)):
			with self.subTest(field=field):
				old = self.card[field]
				self.card[field] = value
				with self.assertRaisesRegex(ValueError, "not eligible"):
					self.plan.validate()
				self.card[field] = old

	def test_duplicate_and_cross_company_cards_are_rejected(self):
		self.plan.job_cards.append(Row(job_card="JC1"))
		with self.assertRaisesRegex(ValueError, "only once"):
			self.plan.validate()
		self.plan.job_cards.pop()
		self.card.company = "OTHER"
		with self.assertRaisesRegex(ValueError, "different company"):
			self.plan.validate()

	def test_estimates_respect_piece_count_and_reject_overage(self):
		self.plan.source_serial_no = "SERIAL1"
		self.plan.pieces = [Row(shape="Rectangle", length_mm=100, width_mm=50, quantity="2")]
		cutting = Mock(OVERAGE_TOLERANCE=0.001)
		cutting.dimension_symbols.return_value = {"length": "L", "width": "W"}
		cutting.source_details.return_value = {"pricing_snapshot": {"quantity": 10, "rule": {"params": [{"data_source": "custom_length_mm"}]}}, "length_mm": 200, "width_mm": 100, "weight": 20}
		cutting.fits.return_value = True
		cutting.compute_piece.return_value = {"pricing_qty": 2.5, "weight_kg": 3.25, "value": 5}
		cutting.pricing_totals.return_value = {"pricing_uom": "Kg", "source_pricing_qty": 10, "planned": 4, "remaining": 6, "overage": 0}
		package = types.ModuleType("erpnext_ui")
		package.cutting_estimation = cutting
		with patch.dict(sys.modules, {package.__name__: package}):
			self.plan.estimate_pieces()
			self.assertEqual(self.plan.planned_weight_kg, 6.5)
			self.assertEqual(self.plan.pieces[0].estimated_pricing_qty, 2.5)
			self.assertEqual(cutting.pricing_totals.call_args.args[1], [5.0])
			cutting.pricing_totals.return_value["overage"] = 1
			with self.assertRaisesRegex(ValueError, "exceed"):
				self.plan.estimate_pieces()

	def test_unmapped_pricing_rule_leaves_estimates_unavailable_but_checks_fit(self):
		self.plan.source_serial_no = "SERIAL1"
		self.plan.pieces = [Row(shape="Rectangle", length_mm=100, width_mm=50, quantity=1, estimated_value=42)]
		cutting = Mock()
		cutting.dimension_symbols.return_value = {}
		cutting.source_details.return_value = {"pricing_snapshot": {"rule": {"formula_mode": "Formula", "params": []}}, "length_mm": 200, "width_mm": 100}
		cutting.fits.return_value = True
		package = types.ModuleType("erpnext_ui")
		package.cutting_estimation = cutting
		with patch.dict(sys.modules, {package.__name__: package}):
			self.plan.estimate_pieces()
			self.assertIn("estimates are unavailable", self.plan.estimate_note)
			self.assertIsNone(self.plan.pieces[0].estimated_value)
			cutting.compute_piece.assert_not_called()
			cutting.fits.return_value = False
			with self.assertRaisesRegex(ValueError, "does not fit"):
				self.plan.estimate_pieces()


if __name__ == "__main__":
	unittest.main()
