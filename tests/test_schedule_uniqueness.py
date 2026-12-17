"""A sales line can have one active operation schedule at a time."""
import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

frappe = types.ModuleType("frappe")
frappe._ = lambda message: message
frappe.throw = lambda message: (_ for _ in ()).throw(ValueError(message))
frappe.db = types.SimpleNamespace(get_value=Mock(return_value="LINE-1"), sql=Mock(return_value=[]))
spec = importlib.util.spec_from_file_location("schedule_uniqueness_test", Path(__file__).resolve().parents[1] / "erpnext_ui/schedule_uniqueness.py")
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe}):
    spec.loader.exec_module(module)


class ScheduleUniquenessTests(unittest.TestCase):
    def setUp(self):
        frappe.db.get_value.reset_mock(return_value=True)
        frappe.db.get_value.return_value = "LINE-1"
        frappe.db.sql.reset_mock(return_value=True)
        frappe.db.sql.return_value = []

    def test_locks_exact_sales_line_and_excludes_current_plan(self):
        module.ensure_unique_active_schedule("SO-1", "LINE-1", "PLAN-1")
        frappe.db.get_value.assert_called_once_with("Sales Order Item", "LINE-1", "name", for_update=True)
        query, params = frappe.db.sql.call_args.args
        self.assertIn("docstatus < 2", query)
        self.assertIn("FOR UPDATE", query)
        self.assertEqual(params, ("SO-1", "LINE-1", "PLAN-1"))

    def test_existing_draft_or_submitted_plan_is_rejected(self):
        frappe.db.sql.return_value = [("OTHER",)]
        with self.assertRaisesRegex(ValueError, "already exists"):
            module.ensure_unique_active_schedule("SO-1", "LINE-1")

    def test_missing_line_is_rejected_before_query(self):
        frappe.db.get_value.return_value = None
        with self.assertRaisesRegex(ValueError, "no longer exists"):
            module.ensure_unique_active_schedule("SO-1", "LINE-1")
        frappe.db.sql.assert_not_called()

    def test_document_event_checks_line_and_runs_duplicate_guard(self):
        class Doc(dict):
            __getattr__ = dict.get
        doc = Doc(name="PLAN", docstatus=0, sales_order="SO-1", sales_order_item="LINE-1")
        valid_line = types.SimpleNamespace(parent="SO-1", parenttype="Sales Order", parentfield="items")
        with patch.object(frappe.db, "get_value", return_value=valid_line), patch.object(module, "ensure_unique_active_schedule") as guard:
            module.validate_active_schedule(doc)
        guard.assert_called_once_with("SO-1", "LINE-1", "PLAN")

    def test_document_event_does_not_block_cancellation(self):
        class Doc(dict):
            __getattr__ = dict.get
        module.validate_active_schedule(Doc(docstatus=2))
        frappe.db.get_value.assert_not_called()
