"""Check preferred operation times without a running Frappe site."""

import importlib.util
import sys
import types
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import Mock, patch

frappe = types.ModuleType("frappe")
frappe.whitelist = lambda **kwargs: lambda fn: fn
frappe.throw = Mock(side_effect=lambda message: (_ for _ in ()).throw(ValueError(message)))
frappe.msgprint = Mock()
utils = types.ModuleType("frappe.utils")
utils.get_datetime = lambda value: value if isinstance(value, datetime) else datetime.fromisoformat(value)
native = types.ModuleType("erpnext.manufacturing.doctype.work_order.work_order")


class NativeWorkOrder:
	def get(self, name):
		return getattr(self, name, None)

	def get_doc_before_save(self):
		return None

	def update_work_order_qty_in_so(self):
		return "native"

	def validate(self):
		pass

	def create_job_card(self):
		return "native-created"

	def set_work_order_operations(self):
		self.operations = [Row(operation="Weld", bom="B1"), Row(operation="Weld", bom="B1")]

	def set(self, key, value):
		setattr(self, key, value)

	def append(self, key, value):
		getattr(self, key).append(Row(value))

	def set_operation_start_end_time(self, row, idx):
		row.planned_start_time = datetime(2026, 11, 27, 9)
		row.planned_end_time = row.planned_start_time + timedelta(minutes=row.time_in_mins)

	def prepare_data_for_job_card(self, row, idx, plan_days, enabled):
		return "native"


native.WorkOrder = NativeWorkOrder
naming = types.ModuleType("frappe.model.naming")
def set_new_name(row):
	row.name = "WO-ROW-" + str(id(row))
naming.set_new_name = set_new_name
modules = {"frappe": frappe, "frappe.utils": utils, "frappe.model.naming": naming, native.__name__: native}
spec = importlib.util.spec_from_file_location("scheduling_under_test", Path(__file__).resolve().parents[1] / "erpnext_ui/work_order_scheduling.py")
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, modules):
	spec.loader.exec_module(module)


class Row(dict):
	__getattr__ = dict.get
	__setattr__ = dict.__setitem__
	def set(self, key, value):
		self[key] = value


class ScheduleTests(unittest.TestCase):
	def setUp(self):
		self.modules = patch.dict(sys.modules, modules)
		self.modules.start()
		self.addCleanup(self.modules.stop)
		self.order = module.PreferredScheduleWorkOrder()
		self.row = Row(idx=1, operation="Weld", time_in_mins=60)
		self.order.operations = [self.row]
		frappe.msgprint.reset_mock()

	def test_direct_progress_is_line_scoped_and_uses_sales_units(self):
		db = Mock()
		self.order.production_plan = "PP"
		self.order.project = "P"
		self.order.bom_no = "BOM"
		self.order.sales_order = "SO"
		self.order.sales_order_item = "LINE"
		self.order.production_item = "FG"
		self.order.product_bundle_item = self.order.production_plan_sub_assembly_item = None
		self.order.stock_uom = "Kg"
		with patch.object(frappe, "db", db, create=True):
			db.exists.return_value = False
			self.assertEqual(self.order.update_work_order_qty_in_so(), "native")
			db.set_value.assert_not_called()
			db.exists.return_value = True
			db.get_value.return_value = 12.5
			for stock, sales in [(125, 10), (37.5, 3), (0, 0)]:
				db.sql.return_value = [(stock,)]
				self.order.update_work_order_qty_in_so()
				self.assertEqual(db.sql.call_args.args[1], ("SO", "LINE", "FG"))
				db.set_value.assert_called_with("Sales Order Item", "LINE", "work_order_qty", sales)
			db.get_value.return_value = 0
			with self.assertRaisesRegex(ValueError, "conversion factor"):
				self.order.update_work_order_qty_in_so()

	def test_preferred_start_moves_operation_without_changing_duration(self):
		self.row.custom_preferred_start = "2026-11-27 11:00:00"
		self.order.set_operation_start_end_time(self.row, 0)
		self.assertEqual(self.row.planned_start_time, datetime(2026, 11, 27, 11))
		self.assertEqual(self.row.planned_end_time, datetime(2026, 11, 27, 12))

	def test_preferred_start_does_not_move_before_native_sequence(self):
		self.row.custom_preferred_start = "2026-11-27 08:00:00"
		self.order.set_operation_start_end_time(self.row, 0)
		self.assertEqual(self.row.planned_start_time, datetime(2026, 11, 27, 9))

	def test_job_cards_are_deferred_until_release(self):
		self.order.flags = Row(allow_job_card_release=False)
		self.assertIsNone(self.order.create_job_card())
		self.order.flags.allow_job_card_release = True
		self.assertEqual(self.order.create_job_card(), "native-created")

	def test_release_checks_existing_cards_and_calls_native_scheduler_once(self):
		order = Mock(name="order")
		order.name = "WO1"
		order.docstatus = 1
		order.status = "Not Started"
		order.operations = [Row(operation="Weld")]
		order.flags = Row()
		db = Mock()
		db.exists.return_value = False
		with patch.object(frappe, "get_doc", Mock(return_value=order), create=True), patch.object(frappe, "has_permission", Mock(), create=True), patch.object(frappe, "db", db, create=True):
			self.assertEqual(module.release_work_order("WO1"), {"name": "WO1"})
			order.create_job_card.assert_called_once()
			self.assertFalse(order.flags.allow_job_card_release)
			db.get_value.assert_called_once_with("Work Order", "WO1", "name", for_update=True)
			db.exists.return_value = True
			with self.assertRaisesRegex(ValueError, "already exist"):
				module.release_work_order("WO1")
			order.create_job_card.assert_called_once()

	def test_release_requires_job_card_create_permission(self):
		order = Mock()
		order.check_permission = Mock()
		db = Mock()
		permission = Mock(side_effect=PermissionError("not allowed"))
		with patch.object(frappe, "get_doc", Mock(return_value=order), create=True), patch.object(frappe, "has_permission", permission, create=True), patch.object(frappe, "db", db, create=True):
			with self.assertRaises(PermissionError):
				module.release_work_order("WO1")
			db.get_value.assert_not_called()
			order.create_job_card.assert_not_called()

	def test_release_rejects_draft_stopped_and_no_operations(self):
		order = Mock(name="order")
		order.name = "WO1"
		order.flags = Row()
		db = Mock()
		with patch.object(frappe, "get_doc", Mock(return_value=order), create=True), patch.object(frappe, "has_permission", Mock(), create=True), patch.object(frappe, "db", db, create=True):
			for docstatus, status, operations in [(0, "Not Started", [Row()]), (1, "Stopped", [Row()]), (1, "Not Started", [])]:
				order.docstatus, order.status, order.operations = docstatus, status, operations
				with self.subTest(status=status, docstatus=docstatus, operations=operations), self.assertRaises(ValueError):
					module.release_work_order("WO1")
			order.create_job_card.assert_not_called()

	def test_invalid_preferred_window_is_rejected(self):
		self.row.custom_preferred_start = "2026-11-27 11:00:00"
		self.row.custom_preferred_end = "2026-11-27 10:00:00"
		with patch.object(frappe, "get_meta", return_value=Mock(has_field=Mock(return_value=False)), create=True), self.assertRaisesRegex(ValueError, "preferred end"):
			self.order.validate()

	def test_missed_end_target_warns_after_native_scheduling(self):
		self.row.planned_end_time = datetime(2026, 11, 27, 12)
		self.row.custom_preferred_end = "2026-11-27 11:00:00"
		self.assertEqual(self.order.prepare_data_for_job_card(self.row, 0, 30, True), "native")
		frappe.msgprint.assert_called_once()

	def test_bom_rules_follow_exact_repeated_operation_row(self):
		self.order.bom_no = "B1"
		frappe.get_all = Mock(return_value=[Row(name="BOM-ROW-1"), Row(name="BOM-ROW-2")])
		frappe.get_doc = Mock(return_value=Row(custom_approval_rules=[
			Row(operation_row="BOM-ROW-2", approval_point="Before Start", instruction="Approve drawing", approval_role="Manager", attachment_required=1)]))
		self.order.set_work_order_operations()
		self.assertEqual(len(self.order.custom_approval_rules), 1)
		self.assertEqual(self.order.custom_approval_rules[0].operation_row, self.order.operations[1].name)
		self.assertNotEqual(self.order.custom_approval_rules[0].operation_row, self.order.operations[0].name)
		self.assertEqual(self.order.custom_approval_rules[0].attachment_required, 1)


if __name__ == "__main__":
	unittest.main()
