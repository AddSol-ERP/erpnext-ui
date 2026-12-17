"""Review confirmations become invalid if the planned or actual rule changes."""
import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import patch

frappe = types.ModuleType("frappe")
frappe.throw = lambda message: (_ for _ in ()).throw(ValueError(message))
frappe.whitelist = lambda **kwargs: lambda function: function
frappe.get_meta = lambda name: types.SimpleNamespace(has_field=lambda field: True)
frappe.get_all = lambda *args, **kwargs: [Row(name="PLAN", modified="2026-01-01")]
frappe.get_doc = lambda *args: Row(name="PLAN", modified="2026-01-01", schedule_items=[Row(operation_head="Weld", approval_template="CHP")])
utils = types.ModuleType("frappe.utils")
utils.get_datetime = lambda value: value
wo_module = types.ModuleType("erpnext.manufacturing.doctype.work_order.work_order")
wo_module.WorkOrder = type("WorkOrder", (), {})
spec = importlib.util.spec_from_file_location("review_test", Path(__file__).resolve().parents[1] / "erpnext_ui/work_order_scheduling.py")
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe, "frappe.utils": utils, "erpnext.manufacturing.doctype.work_order.work_order": wo_module}):
    spec.loader.exec_module(module)


class Row(dict):
    __getattr__ = dict.get
    __setattr__ = dict.__setitem__


class Order(Row):
    def get_doc_before_save(self): return self.get("previous")


class ReviewTests(unittest.TestCase):
    def order(self, **values):
        return Order(sales_order="SO", sales_order_item="LINE", docstatus=0,
            operations=[Row(name="OP1", operation="Weld", custom_operation_head="Weld")],
            custom_approval_rules=[], **values)

    def test_conflict_requires_confirmation_at_submission(self):
        order = self.order()
        order.docstatus = 1
        with self.assertRaisesRegex(ValueError, "confirm"):
            module.validate_plan_review(order)

    def test_confirmation_invalidated_by_changed_plan(self):
        order = self.order(custom_operation_plan_reviewed=1)
        module.validate_plan_review(order)
        self.assertTrue(order.custom_operation_plan_review_hash)
        previous = Row(docstatus=0, custom_operation_plan_reviewed=1, custom_operation_plan_review_hash=order.custom_operation_plan_review_hash)
        order.previous = previous
        order.custom_approval_rules = [Row(operation_row="OP1", approval_template="Different")]
        module.validate_plan_review(order)
        self.assertEqual(order.custom_operation_plan_reviewed, 0)
        order.docstatus = 1
        with self.assertRaisesRegex(ValueError, "confirm"):
            module.validate_plan_review(order)

    def test_confirmation_invalidated_when_preferred_dates_change(self):
        order = self.order(custom_operation_plan_reviewed=1)
        module.validate_plan_review(order)
        order.previous = Row(docstatus=0, custom_operation_plan_reviewed=1, custom_operation_plan_review_hash=order.custom_operation_plan_review_hash)
        order.operations[0].custom_preferred_start = "2026-02-01 09:00:00"
        module.validate_plan_review(order)
        self.assertEqual(order.custom_operation_plan_reviewed, 0)

    def test_matching_rule_needs_no_confirmation(self):
        order = self.order()
        order.docstatus = 1
        order.custom_approval_rules = [Row(operation_row="OP1", approval_template="CHP")]
        module.validate_plan_review(order)
        self.assertEqual(order.custom_operation_plan_reviewed, 0)

    def test_both_planned_stages_must_match(self):
        plan = Row(name="PLAN", modified="2026-01-01", schedule_items=[Row(operation_head="Weld", before_start_template="START", after_work_template="END")])
        order = self.order()
        order.docstatus = 1
        order.custom_approval_rules = [Row(operation_row="OP1", approval_template="START"), Row(operation_row="OP1", approval_template="END")]
        with patch.object(frappe, "get_doc", return_value=plan):
            module.validate_plan_review(order)
            order.custom_approval_rules.pop()
            with self.assertRaisesRegex(ValueError, "confirm"):
                module.validate_plan_review(order)

    def test_submitted_history_is_not_revalidated(self):
        order = self.order(previous=Row(docstatus=1))
        order.docstatus = 1
        module.validate_plan_review(order)

    def test_missing_planned_operation_requires_review(self):
        order = self.order()
        order.operations = []
        order.docstatus = 1
        with self.assertRaisesRegex(ValueError, "confirm"):
            module.validate_plan_review(order)

    def test_repeated_head_requires_review_even_if_rules_match(self):
        order = self.order()
        order.operations.append(Row(name="OP2", operation="Weld", custom_operation_head="Weld"))
        order.custom_approval_rules = [Row(operation_row="OP1", approval_template="CHP"), Row(operation_row="OP2", approval_template="CHP")]
        order.docstatus = 1
        with self.assertRaisesRegex(ValueError, "confirm"):
            module.validate_plan_review(order)

    def test_explicit_plan_avoids_guessing_between_multiple_plans(self):
        order = self.order(custom_operation_schedule_plan="CHOSEN", project="P", company="C")
        order.docstatus = 1
        order.custom_approval_rules = [Row(operation_row="OP1", approval_template="CHP")]
        selected = types.ModuleType("erpnext_ui.operation_planning")
        calls = []
        def validate(*args):
            calls.append(args)
            return Row(name="CHOSEN", modified="2026-01-01", schedule_items=[Row(operation_head="Weld", approval_template="CHP")])
        selected.validate_selected_schedule = validate
        with patch.dict(sys.modules, {"erpnext_ui.operation_planning": selected}), patch.object(frappe, "get_all", side_effect=AssertionError("must not guess a plan")):
            module.validate_plan_review(order)
        self.assertEqual(calls, [("CHOSEN", "P", "C", "SO", "LINE")])


if __name__ == "__main__":
    unittest.main()
