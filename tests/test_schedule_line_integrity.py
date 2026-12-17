"""Sales line validation without requiring a running Frappe site."""
import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import patch

frappe = types.ModuleType("frappe")
frappe._ = lambda value: value
frappe.throw = lambda message: (_ for _ in ()).throw(ValueError(message))
frappe.db = types.SimpleNamespace(get_value=lambda *args, **kwargs: None)
document = types.ModuleType("frappe.model.document")
document.Document = type("Document", (), {})
spec = importlib.util.spec_from_file_location("schedule_line_integrity", Path(__file__).resolve().parents[1] / "erpnext_ui/addsol_sales_costing/doctype/operation_schedule_plan/operation_schedule_plan.py")
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe, "frappe.model.document": document}):
    spec.loader.exec_module(module)


class Row(dict):
    __getattr__ = dict.get


class ScheduleLineIntegrityTests(unittest.TestCase):
    def plan(self, line=None, order="SO-1", previous=None):
        plan = module.OperationSchedulePlan()
        plan.sales_order_item = line
        plan.sales_order = order
        plan.get_doc_before_save = lambda: previous
        return plan

    def test_previously_linked_line_cannot_be_cleared(self):
        with self.assertRaisesRegex(ValueError, "Select a Production Item"):
            self.plan(previous=Row(sales_order_item="LINE-1"))._validate_sales_order_item()

    def test_unlinked_legacy_plan_requires_a_production_item_on_save(self):
        with self.assertRaisesRegex(ValueError, "Select a Production Item"):
            self.plan(previous=Row(sales_order_item=None))._validate_sales_order_item()

    def test_row_must_belong_to_selected_order(self):
        plan = self.plan(line="LINE-1")
        with patch.object(frappe.db, "get_value", return_value=Row(parent="SO-2", parenttype="Sales Order", parentfield="items")):
            with self.assertRaisesRegex(ValueError, "must belong"):
                plan._validate_sales_order_item()

    def test_legacy_plan_can_be_linked_to_a_valid_row(self):
        plan = self.plan(line="LINE-1", previous=Row(sales_order_item=None))
        with patch.object(frappe.db, "get_value", return_value=Row(parent="SO-1", parenttype="Sales Order", parentfield="items")):
            plan._validate_sales_order_item()


if __name__ == "__main__":
    unittest.main()
