"""The schedule routing migration must fail if synchronization is incomplete."""

import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

frappe = types.ModuleType("frappe")
frappe.reload_doc = Mock()
frappe.clear_cache = Mock()
frappe.get_meta = Mock()
frappe.db = Mock()
frappe.throw = lambda message: (_ for _ in ()).throw(ValueError(message))
spec = importlib.util.spec_from_file_location(
	"schedule_routing_migration", Path(__file__).resolve().parents[1] / "erpnext_ui/patches/planning/sync_schedule_routing.py"
)
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe}):
	spec.loader.exec_module(module)


class ScheduleRoutingMigrationTests(unittest.TestCase):
	def setUp(self):
		frappe.reload_doc.reset_mock()
		frappe.clear_cache.reset_mock()
		frappe.get_meta.reset_mock()
		frappe.db.reset_mock()
		frappe.get_meta.return_value.get_field.return_value = types.SimpleNamespace(fieldtype="Link", options="Routing")
		frappe.db.has_column.return_value = True

	def test_reloads_and_verifies_metadata_and_column(self):
		module.execute()
		frappe.reload_doc.assert_called_once_with("addsol_sales_costing", "doctype", "operation_schedule_plan", force=True)
		frappe.db.has_column.assert_called_once_with("Operation Schedule Plan", "routing")

	def test_missing_field_or_column_fails(self):
		frappe.get_meta.return_value.get_field.return_value = None
		with self.assertRaisesRegex(ValueError, "metadata"):
			module.execute()
		frappe.get_meta.return_value.get_field.return_value = types.SimpleNamespace(fieldtype="Link", options="Routing")
		frappe.db.has_column.return_value = False
		with self.assertRaisesRegex(ValueError, "database column"):
			module.execute()
