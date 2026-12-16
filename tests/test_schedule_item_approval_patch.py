"""Check the per-operation rule field is installed on upgraded sites."""
import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

frappe = types.ModuleType("frappe")
frappe.get_app_path = Mock(return_value="/app/operation_schedule_plan_item.json")
frappe.clear_cache = Mock()
frappe.get_meta = Mock()
frappe.db = types.SimpleNamespace(has_column=Mock())
frappe.throw = lambda message: (_ for _ in ()).throw(ValueError(message))
import_file = types.ModuleType("frappe.modules.import_file")
import_file.import_file_by_path = Mock()
spec = importlib.util.spec_from_file_location("schedule_item_approval_patch", Path(__file__).resolve().parents[1] / "erpnext_ui/patches/planning/sync_schedule_item_approval.py")
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe, "frappe.modules.import_file": import_file}):
    spec.loader.exec_module(module)


class ApprovalFieldPatchTests(unittest.TestCase):
    def setUp(self):
        frappe.get_meta.return_value.get_field.return_value = types.SimpleNamespace(fieldtype="Link", options="UI Operation Approval Template", hidden=0)
        frappe.db.has_column.return_value = True
        import_file.import_file_by_path.reset_mock()

    def test_syncs_child_metadata_and_column(self):
        module.execute()
        import_file.import_file_by_path.assert_called_once_with("/app/operation_schedule_plan_item.json", force=True)
        frappe.db.has_column.assert_called_with("Operation Schedule Plan Item", "approval_template")

    def test_missing_or_hidden_field_is_rejected(self):
        for field in (None, types.SimpleNamespace(fieldtype="Link", options="UI Operation Approval Template", hidden=1)):
            frappe.get_meta.return_value.get_field.return_value = field
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, "metadata"):
                module.execute()

    def test_missing_column_is_rejected(self):
        frappe.db.has_column.return_value = False
        with self.assertRaisesRegex(ValueError, "database column"):
            module.execute()


if __name__ == "__main__":
    unittest.main()
