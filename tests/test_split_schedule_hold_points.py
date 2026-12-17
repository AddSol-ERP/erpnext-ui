"""Legacy hold points must migrate to their stage without touching snapshots."""
import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


class Row(dict):
    __getattr__ = dict.get


frappe = types.ModuleType("frappe")
frappe.db = Mock()
frappe.throw = lambda message: (_ for _ in ()).throw(ValueError(message))
custom = types.ModuleType("frappe.custom.doctype.custom_field.custom_field")
custom.create_custom_fields = Mock()
sync = types.ModuleType("erpnext_ui.patches.planning.sync_schedule_item_approval")
sync.execute = Mock()
spec = importlib.util.spec_from_file_location("split_hold_points_test", Path(__file__).resolve().parents[1] / "erpnext_ui/patches/planning/split_schedule_hold_points.py")
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe, custom.__name__: custom, sync.__name__: sync}):
    spec.loader.exec_module(module)


class SplitHoldPointTests(unittest.TestCase):
    def setUp(self):
        frappe.db.reset_mock()

    def test_moves_schedule_and_routing_choices_to_matching_stage(self):
        frappe.db.sql.side_effect = [
            [Row(name="S1", approval_template="START", approval_point="Before Start"), Row(name="S2", approval_template="END", approval_point="After Work")],
            [Row(name="R1", custom_approval_template="END", approval_point="After Work")],
        ]
        module.execute()
        values = [call.args for call in frappe.db.set_value.call_args_list]
        self.assertEqual(values[0], ("Operation Schedule Plan Item", "S1", {"before_start_template": "START", "approval_template": None}))
        self.assertEqual(values[1][2]["after_work_template"], "END")
        self.assertEqual(values[2], ("BOM Operation", "R1", {"custom_after_work_template": "END", "custom_approval_template": None}))

    def test_invalid_or_conflicting_legacy_choice_stops_migration(self):
        for row in (Row(name="S1", approval_template="OLD", approval_point=None), Row(name="S1", approval_template="OLD", approval_point="Before Start", before_start_template="OTHER")):
            frappe.db.reset_mock()
            frappe.db.sql.side_effect = [[row]]
            with self.assertRaisesRegex(ValueError, "Cannot migrate"):
                module.execute()
            frappe.db.set_value.assert_not_called()


if __name__ == "__main__":
    unittest.main()
