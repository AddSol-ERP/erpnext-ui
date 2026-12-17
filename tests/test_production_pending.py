"""Pending production uses stock UOM and avoids double-counting progress."""

import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


class Doc(dict):
	__getattr__ = dict.get

	def check_permission(self, _action):
		pass

	def get_doc_before_save(self):
		return self.get("before")


class ProductionPendingTest(unittest.TestCase):
	def setUp(self):
		frappe = types.ModuleType("frappe")
		frappe.throw = lambda msg: (_ for _ in ()).throw(ValueError(msg))
		frappe.db = types.SimpleNamespace(get_value=Mock(), sql=Mock(side_effect=lambda query, args: [] if "FOR UPDATE" in query else [(3,)]))
		utils = types.ModuleType("frappe.utils")
		utils.flt = lambda value: float(value or 0)
		self.line = Doc(name="LINE", parent="SO", item_code="FG", qty=10, stock_qty=20, conversion_factor=2, work_order_qty=0, delivered_qty=0)
		self.order = Doc(name="SO", docstatus=1, company="C", project="P")
		frappe.get_doc = lambda dt, name: self.line if dt == "Sales Order Item" else self.order
		self.frappe = frappe
		spec = importlib.util.spec_from_file_location("production_pending_tested", Path(__file__).resolve().parents[1] / "erpnext_ui/production_pending.py")
		self.module = importlib.util.module_from_spec(spec)
		with patch.dict(sys.modules, {"frappe": frappe, "frappe.utils": utils}):
			spec.loader.exec_module(self.module)

	def plan(self, qty, before=None):
		return Doc(name="PLAN", docstatus=0, company="C", project="P", before=before,
			po_items=[Doc(sales_order_item="LINE", sales_order="SO", item_code="FG", planned_qty=qty)])

	def test_pending_accounts_for_stock_uom_and_existing_plans(self):
		self.assertEqual(self.module.pending_quantity(self.line, 3), 17)
		self.line["delivered_qty"] = 4
		self.assertEqual(self.module.pending_quantity(self.line, 3), 12)

	def test_rejects_quantity_over_pending_and_locks_source(self):
		with self.assertRaisesRegex(ValueError, "pending quantity"):
			self.module.validate_sales_order_quantities(self.plan(18))
		self.frappe.db.get_value.assert_called_once_with("Sales Order Item", "LINE", "name", for_update=True)

	def test_existing_plan_is_not_rejected_when_it_has_been_delivered(self):
		before = self.plan(10)
		self.line["delivered_qty"] = 8
		self.module.validate_sales_order_quantities(self.plan(10, before))

	def test_cross_project_line_is_rejected(self):
		self.order["project"] = "OTHER"
		with self.assertRaisesRegex(ValueError, "project and company"):
			self.module.validate_sales_order_quantities(self.plan(2))

	def test_existing_active_production_plan_for_same_line_is_rejected(self):
		self.frappe.db.sql.side_effect = lambda query, args: [("OTHER-PLAN",)] if "FOR UPDATE" in query else [(3,)]
		with self.assertRaisesRegex(ValueError, "already exists"):
			self.module.validate_sales_order_quantities(self.plan(2))

	def test_duplicate_check_excludes_current_and_cancelled_plans(self):
		self.module.validate_sales_order_quantities(self.plan(2))
		query, args = self.frappe.db.sql.call_args_list[0].args
		self.assertEqual(args, ("LINE", "PLAN"))
		self.assertIn("docstatus < 2", query)
		self.assertIn("FOR UPDATE", query)

	def test_cancelled_plan_does_not_run_duplicate_check(self):
		plan = self.plan(2)
		plan["docstatus"] = 2
		self.module.validate_sales_order_quantities(plan)
		self.frappe.db.sql.assert_not_called()

	def test_pending_selector_detects_active_plans_for_exact_line(self):
		self.frappe.db.sql.side_effect = None
		self.frappe.db.sql.return_value = [("PLAN-1",)]
		self.assertTrue(self.module.has_active_production_plan("LINE"))
		query, args = self.frappe.db.sql.call_args.args
		self.assertEqual(args, ("LINE",))
		self.assertIn("docstatus < 2", query)
		self.frappe.db.sql.return_value = []
		self.assertFalse(self.module.has_active_production_plan("OTHER-LINE"))


if __name__ == "__main__":
	unittest.main()
