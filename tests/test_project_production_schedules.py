"""Operation-plan selection retains the exact permitted sales line."""
import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import patch


class Row(dict):
    __getattr__ = dict.get


class ProductionScheduleTests(unittest.TestCase):
    def test_only_pending_matching_lines_are_returned(self):
        frappe = types.ModuleType("frappe")
        frappe.whitelist = lambda **kwargs: lambda fn: fn
        frappe.validate_and_sanitize_search_inputs = lambda fn: fn
        frappe.has_permission = lambda *args, **kwargs: True
        frappe.get_meta = lambda doctype: types.SimpleNamespace(has_field=lambda field: True)
        headers = [Row(name="A", sales_order="SO-1", sales_order_item="L1"),
                   Row(name="B", sales_order="SO-2", sales_order_item="L1"),
                   Row(name="C", sales_order="SO-1", sales_order_item="L2")]
        frappe.get_list = lambda doctype, **kwargs: headers
        checked = []
        frappe.get_doc = lambda doctype, name: types.SimpleNamespace(name=name, check_permission=lambda permission: checked.append((name, permission)))
        api = types.ModuleType("erpnext_ui.api")
        api.get_project_pending_production_items = lambda project: [{"row": "L1", "sales_order": "SO-1", "pending_qty": 3}]
        path = Path(__file__).resolve().parents[1] / "erpnext_ui/operation_planning.py"
        spec = importlib.util.spec_from_file_location("schedule_selection_test", path)
        module = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, {"frappe": frappe, "erpnext_ui.api": api}):
            spec.loader.exec_module(module)
            result = module.get_project_production_schedules("PROJECT")
        self.assertEqual([row["name"] for row in result], ["A"])
        self.assertEqual(result[0]["row"], "L1")
        self.assertEqual(checked, [("A", "read")])

    def test_selected_plan_must_match_the_exact_line_and_be_submitted(self):
        frappe = types.ModuleType("frappe")
        frappe.whitelist = lambda **kwargs: lambda fn: fn
        frappe.validate_and_sanitize_search_inputs = lambda fn: fn
        frappe.get_meta = lambda doctype: types.SimpleNamespace(has_field=lambda field: True)
        frappe.throw = lambda message: (_ for _ in ()).throw(ValueError(message))
        plan = Row(name="A", docstatus=1, project="P", company="C", sales_order="SO", sales_order_item="L1")
        plan.check_permission = lambda permission: None
        frappe.get_doc = lambda *args: plan
        path = Path(__file__).resolve().parents[1] / "erpnext_ui/operation_planning.py"
        spec = importlib.util.spec_from_file_location("schedule_validation_test", path)
        module = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, {"frappe": frappe}):
            spec.loader.exec_module(module)
            self.assertIs(module.validate_selected_schedule("A", "P", "C", "SO", "L1"), plan)
            with self.assertRaisesRegex(ValueError, "exact Sales Order line"):
                module.validate_selected_schedule("A", "P", "C", "SO", "L2")
            plan.docstatus = 0
            with self.assertRaisesRegex(ValueError, "submitted"):
                module.validate_selected_schedule("A", "P", "C", "SO", "L1")


if __name__ == "__main__":
    unittest.main()
