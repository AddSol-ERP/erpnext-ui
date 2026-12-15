"""The schedule routing migration must fail if synchronization is incomplete."""

import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

frappe = types.ModuleType("frappe")
frappe.get_app_path = Mock(return_value="/erpnext_ui/operation_schedule_plan.json")
frappe.clear_cache = Mock()
frappe.get_meta = Mock()
frappe.db = Mock()
frappe.throw = lambda message: (_ for _ in ()).throw(ValueError(message))
spec = importlib.util.spec_from_file_location(
	"schedule_routing_migration", Path(__file__).resolve().parents[1] / "erpnext_ui/patches/planning/sync_schedule_routing.py"
)
module = importlib.util.module_from_spec(spec)
import_file = types.ModuleType("frappe.modules.import_file")
import_file.import_file_by_path = Mock()
with patch.dict(sys.modules, {"frappe": frappe, "frappe.modules": types.ModuleType("frappe.modules"), "frappe.modules.import_file": import_file}):
	spec.loader.exec_module(module)


class ScheduleRoutingMigrationTests(unittest.TestCase):
	def setUp(self):
		frappe.get_app_path.reset_mock()
		import_file.import_file_by_path.reset_mock()
		frappe.clear_cache.reset_mock()
		frappe.get_meta.reset_mock()
		frappe.db.reset_mock()
		frappe.get_meta.return_value.get_field.return_value = types.SimpleNamespace(fieldtype="Link", options="Routing")
		frappe.db.has_column.return_value = True

	def test_reloads_and_verifies_metadata_and_column(self):
		module.execute()
		frappe.get_app_path.assert_called_once_with("erpnext_ui", "addsol_sales_costing", "doctype", "operation_schedule_plan", "operation_schedule_plan.json")
		import_file.import_file_by_path.assert_called_once_with("/erpnext_ui/operation_schedule_plan.json", force=True)
		frappe.get_meta.assert_called_once_with("Operation Schedule Plan", cached=False)
		frappe.db.has_column.assert_called_once_with("Operation Schedule Plan", "routing")

	def test_missing_field_or_column_fails(self):
		frappe.get_meta.return_value.get_field.return_value = None
		with self.assertRaisesRegex(ValueError, "metadata"):
			module.execute()
		frappe.get_meta.return_value.get_field.return_value = types.SimpleNamespace(fieldtype="Link", options="Routing")
		frappe.db.has_column.return_value = False
		with self.assertRaisesRegex(ValueError, "database column"):
			module.execute()
