"""The patch must import this app's metadata and verify the live schema."""
import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

frappe = types.ModuleType("frappe")
frappe.get_app_path = Mock(return_value="/app/operation_schedule_plan.json")
frappe.clear_cache = Mock()
frappe.get_meta = Mock()
frappe.db = types.SimpleNamespace(has_column=Mock())
frappe.throw = lambda message: (_ for _ in ()).throw(ValueError(message))
import_file = types.ModuleType("frappe.modules.import_file")
import_file.import_file_by_path = Mock()
spec = importlib.util.spec_from_file_location("schedule_line_patch", Path(__file__).resolve().parents[1] / "erpnext_ui/patches/planning/sync_schedule_sales_line.py")
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe, "frappe.modules.import_file": import_file}):
    spec.loader.exec_module(module)


class SalesLinePatchTests(unittest.TestCase):
    def setUp(self):
        frappe.get_meta.return_value.get_field.side_effect = lambda name: types.SimpleNamespace(fieldtype="Link", options={"sales_order_item": "Sales Order Item", "routing": "Routing"}[name], hidden=0)
        frappe.db.has_column.return_value = True
        import_file.import_file_by_path.reset_mock()

    def test_imports_app_metadata_and_checks_column(self):
        module.execute()
        import_file.import_file_by_path.assert_called_once_with("/app/operation_schedule_plan.json", force=True)
        frappe.db.has_column.assert_any_call("Operation Schedule Plan", "sales_order_item")
        frappe.db.has_column.assert_any_call("Operation Schedule Plan", "routing")

    def test_missing_field_or_column_fails_migration(self):
        frappe.get_meta.return_value.get_field.side_effect = lambda name: None
        with self.assertRaisesRegex(ValueError, "metadata"):
            module.execute()
        frappe.get_meta.return_value.get_field.side_effect = lambda name: types.SimpleNamespace(fieldtype="Link", options={"sales_order_item": "Sales Order Item", "routing": "Routing"}[name], hidden=0)
        frappe.db.has_column.return_value = False
        with self.assertRaisesRegex(ValueError, "database column"):
            module.execute()

    def test_missing_or_hidden_routing_fails_migration(self):
        for routing in (None, types.SimpleNamespace(fieldtype="Link", options="Routing", hidden=1)):
            frappe.get_meta.return_value.get_field.side_effect = lambda name: (
                types.SimpleNamespace(fieldtype="Link", options="Sales Order Item", hidden=0)
                if name == "sales_order_item" else routing
            )
            with self.subTest(routing=routing), self.assertRaisesRegex(ValueError, "Routing metadata"):
                module.execute()


if __name__ == "__main__":
    unittest.main()
