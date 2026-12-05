"""Verify Job Card cutting details respect both parent permissions."""
import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

class Row(dict):
    __getattr__ = dict.get

frappe = types.ModuleType("frappe")
frappe.whitelist = lambda: lambda function: function
frappe.db = Mock()
frappe.get_doc = Mock()
frappe.get_all = Mock()
frappe.get_list = Mock()
frappe.has_permission = Mock()
spec = importlib.util.spec_from_file_location("cutting_job_card_tested", Path(__file__).resolve().parents[1] / "erpnext_ui/cutting_job_card.py")
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe}):
    spec.loader.exec_module(module)

class JobCardCuttingTests(unittest.TestCase):
    def setUp(self):
        frappe.db.exists.return_value = True
        self.card = Mock()
        frappe.get_doc.return_value = self.card
        frappe.get_all.return_value = [Row(name="P1", parent="PLAN1"), Row(name="P2", parent="PLAN2")]
        frappe.get_list.return_value = [Row(name="PLAN1"), Row(name="PLAN2")]
        frappe.has_permission.side_effect = lambda doctype, action, doc: doc == "PLAN1"

    def test_only_readable_plans_are_returned(self):
        result = module.get_planned_pieces("JC1")
        self.card.check_permission.assert_called_once_with("read")
        self.assertEqual([row["name"] for row in result], ["P1"])
        self.assertEqual(frappe.get_all.call_args.kwargs["filters"]["job_card"], "JC1")
        self.assertEqual(frappe.get_all.call_args.kwargs["filters"]["piece_type"], "Assigned")

    def test_denied_card_stops_before_query(self):
        frappe.get_all.reset_mock()
        self.card.check_permission.side_effect = PermissionError()
        with self.assertRaises(PermissionError):
            module.get_planned_pieces("JC1")
        frappe.get_all.assert_not_called()

    def test_missing_cutting_doctype_is_empty(self):
        frappe.db.exists.return_value = False
        self.assertEqual(module.get_planned_pieces("JC1"), [])
