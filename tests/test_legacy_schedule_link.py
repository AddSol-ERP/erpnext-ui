"""Reviewed legacy schedule links preserve exact parent identity."""
import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

frappe = types.ModuleType("frappe")
frappe.whitelist = lambda **kwargs: lambda function: function
frappe.validate_and_sanitize_search_inputs = lambda function: function
frappe.throw = lambda message, *args: (_ for _ in ()).throw(ValueError(message))
frappe.PermissionError = PermissionError
frappe.session = types.SimpleNamespace(user="Administrator")
frappe.get_roles = lambda: []
frappe.db = types.SimpleNamespace(get_value=Mock(), set_value=Mock())
spec = importlib.util.spec_from_file_location("legacy_schedule_test", Path(__file__).resolve().parents[1] / "erpnext_ui/operation_planning.py")
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe}):
    spec.loader.exec_module(module)


class Doc(dict):
    __getattr__ = dict.get
    __setattr__ = dict.__setitem__
    def check_permission(self, permission): pass
    def add_comment(self, *args, **kwargs): self["comment"] = kwargs["text"]


class LegacyScheduleLinkTests(unittest.TestCase):
    def setUp(self):
        frappe.db.set_value.reset_mock()
        self.plan = Doc(name="PLAN", docstatus=1, sales_order="SO", project="P1", company="C1", sales_order_item=None, work_order=None)
        self.order = types.SimpleNamespace(name="SO", project="P1", company="C1", items=[Doc(name="LINE-1")], check_permission=lambda permission: None)
        frappe.get_doc = lambda doctype, name: self.plan if doctype == "Operation Schedule Plan" else self.order

    def test_valid_exact_line_is_linked_and_audited(self):
        uniqueness = types.ModuleType("erpnext_ui.schedule_uniqueness")
        uniqueness.ensure_unique_active_schedule = Mock()
        with patch.dict(sys.modules, {"erpnext_ui.schedule_uniqueness": uniqueness}):
            module.link_legacy_schedule_line("PLAN", "LINE-1")
        uniqueness.ensure_unique_active_schedule.assert_called_once_with("SO", "LINE-1", "PLAN")
        frappe.db.set_value.assert_called_once_with("Operation Schedule Plan", "PLAN", "sales_order_item", "LINE-1")
        self.assertIn("LINE-1", self.plan.comment)

    def test_other_line_is_rejected_without_writing(self):
        with self.assertRaisesRegex(ValueError, "must belong"):
            module.link_legacy_schedule_line("PLAN", "OTHER")
        frappe.db.set_value.assert_not_called()

    def test_existing_link_is_not_replaced(self):
        self.plan.sales_order_item = "EXISTING"
        with self.assertRaisesRegex(ValueError, "no Sales Order line"):
            module.link_legacy_schedule_line("PLAN", "LINE-1")
        frappe.db.set_value.assert_not_called()


if __name__ == "__main__":
    unittest.main()
