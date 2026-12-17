"""Schedule metadata is checked after every completed migration."""
import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

frappe = types.ModuleType("frappe")
frappe.db = types.SimpleNamespace(exists=Mock(return_value=True), has_column=Mock(return_value=True))
frappe.get_meta = Mock()
master = types.ModuleType("erpnext_ui.planning_master_data")
for name in ("assign_operation_head_defaults", "ensure_cost_heads", "ensure_operation_heads"):
    setattr(master, name, Mock())
parent_patch = types.ModuleType("erpnext_ui.patches.planning.sync_schedule_sales_line")
child_patch = types.ModuleType("erpnext_ui.patches.planning.remove_schedule_chp_field")
parent_patch.execute = Mock()
child_patch.execute = Mock()
spec = importlib.util.spec_from_file_location("planning_setup_test", Path(__file__).resolve().parents[1] / "erpnext_ui/planning_setup.py")
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe, master.__name__: master}):
    spec.loader.exec_module(module)


class MetadataRepairTests(unittest.TestCase):
    def setUp(self):
        parent_patch.execute.reset_mock()
        child_patch.execute.reset_mock()
        frappe.db.exists.return_value = True
        frappe.db.has_column.return_value = True
        self.fields = {
            ("Operation Schedule Plan", "sales_order_item"): "Sales Order Item",
            ("Operation Schedule Plan", "routing"): "Routing",
            ("Operation Schedule Plan Item", "approval_template"): "UI Operation Approval Template",
        }
        def get_meta(doctype, cached=False):
            def get_field(name):
                options = self.fields.get((doctype, name))
                labels = {"approval_template": "Hold Point", "sales_order_item": "Production Item"}
                return types.SimpleNamespace(fieldtype="Link", options=options, hidden=0, label=labels.get(name, name)) if options else None
            return types.SimpleNamespace(get_field=get_field)
        frappe.get_meta.side_effect = get_meta

    def repair(self):
        with patch.dict(sys.modules, {parent_patch.__name__: parent_patch, child_patch.__name__: child_patch}):
            module.ensure_operation_schedule_metadata()

    def test_unchanged_metadata_is_not_reimported(self):
        self.repair()
        parent_patch.execute.assert_not_called()
        child_patch.execute.assert_not_called()

    def test_missing_parent_and_child_are_repaired(self):
        del self.fields[("Operation Schedule Plan", "sales_order_item")]
        del self.fields[("Operation Schedule Plan Item", "approval_template")]
        self.repair()
        parent_patch.execute.assert_called_once_with()
        child_patch.execute.assert_called_once_with()

    def test_missing_database_column_is_repaired(self):
        frappe.db.has_column.side_effect = lambda dt, name: name != "routing"
        try:
            self.repair()
            parent_patch.execute.assert_called_once_with()
            child_patch.execute.assert_not_called()
        finally:
            frappe.db.has_column.side_effect = None

    def test_obsolete_chp_field_triggers_row_metadata_repair(self):
        self.fields[("Operation Schedule Plan Item", "chp")] = "legacy"
        self.repair()
        child_patch.execute.assert_called_once_with()

    def test_outdated_hold_point_label_triggers_row_metadata_repair(self):
        original = frappe.get_meta.side_effect
        def old_label_meta(doctype, cached=False):
            meta = original(doctype, cached=cached)
            get_field = meta.get_field
            def field(name):
                result = get_field(name)
                if result and doctype == "Operation Schedule Plan Item" and name == "approval_template":
                    result.label = "Approval Rule"
                return result
            return types.SimpleNamespace(get_field=field)
        frappe.get_meta.side_effect = old_label_meta
        self.repair()
        child_patch.execute.assert_called_once_with()

    def test_outdated_production_item_label_triggers_parent_metadata_repair(self):
        original = frappe.get_meta.side_effect
        def old_label_meta(doctype, cached=False):
            meta = original(doctype, cached=cached)
            get_field = meta.get_field
            def field(name):
                result = get_field(name)
                if result and doctype == "Operation Schedule Plan" and name == "sales_order_item":
                    result.label = "Sales Order Item"
                return result
            return types.SimpleNamespace(get_field=field)
        frappe.get_meta.side_effect = old_label_meta
        self.repair()
        parent_patch.execute.assert_called_once_with()


if __name__ == "__main__":
    unittest.main()
