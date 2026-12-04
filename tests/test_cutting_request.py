"""Source request and serial enforcement without a running site."""

import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


class Row(dict):
	__getattr__ = dict.get
	__setattr__ = dict.__setitem__
	def check_permission(self, permission):
		if self.get("denied"):
			raise PermissionError(permission)
	def reload(self):
		pass
	def append(self, key, value):
		self.setdefault(key, []).append(Row(value))


frappe = types.ModuleType("frappe")
frappe.whitelist = lambda **kwargs: lambda fn: fn
frappe.throw = lambda message: (_ for _ in ()).throw(ValueError(message))
frappe.get_doc = Mock()
frappe.has_permission = Mock()
frappe.get_meta = Mock(return_value=Mock(has_field=Mock(return_value=True)))
frappe.get_all = Mock(return_value=[])
frappe.new_doc = Mock()
frappe.db = Mock()
frappe.session = Row(user="operator@example.com")
utils = types.ModuleType("frappe.utils")
utils.nowdate = lambda: "2026-12-04"
utils.now_datetime = lambda: "2026-12-04 10:00:00"
workflow = types.ModuleType("frappe.model.workflow")
workflow.get_workflow_name = Mock(return_value=None)
spec = importlib.util.spec_from_file_location("cutting_request_test", Path(__file__).resolve().parents[1] / "erpnext_ui/cutting_request.py")
module = importlib.util.module_from_spec(spec)
modules = {"frappe": frappe, "frappe.utils": utils, "frappe.model.workflow": workflow}
with patch.dict(sys.modules, modules):
	spec.loader.exec_module(module)


class CuttingRequestTests(unittest.TestCase):
	def setUp(self):
		frappe.get_doc.reset_mock()
		frappe.new_doc.reset_mock()
		frappe.db.reset_mock()
		frappe.db.exists.return_value = False
		workflow.get_workflow_name.return_value = None
		self.plan = Row(name="CP1", company="C1", source_serial_no="SER1", cutting_warehouse="CUT")
		self.plan.validate = Mock()
		self.serial = Row(name="SER1", item_code="PLATE", warehouse="STORE", batch_no="B1")
		self.item = Row(name="PLATE", is_stock_item=1, disabled=0, has_serial_no=1, has_batch_no=1, stock_uom="Nos")
		self.request = Row(name="MR1", insert=Mock(), submit=Mock())
		frappe.new_doc.return_value = self.request
		frappe.get_doc.side_effect = lambda doctype, name: {"Cutting Plan": self.plan, "Serial No": self.serial, "Item": self.item}[doctype]
		self.patcher = patch.dict(sys.modules, modules)
		self.patcher.start()
		self.addCleanup(self.patcher.stop)

	def test_request_uses_exact_serial_and_source(self):
		self.assertEqual(module.request_source("CP1"), {"name": "MR1"})
		self.assertEqual(self.request.custom_cutting_serial, "SER1")
		self.assertEqual(self.request["items"][0].from_warehouse, "STORE")
		self.assertEqual(self.request["items"][0].warehouse, "CUT")
		self.request.submit.assert_called_once()

	def test_duplicate_and_workflow_block_submission(self):
		frappe.db.exists.return_value = True
		with self.assertRaisesRegex(ValueError, "already exists"):
			module.request_source("CP1")
		frappe.db.exists.return_value = False
		workflow.get_workflow_name.return_value = "Approval"
		with self.assertRaisesRegex(ValueError, "workflow"):
			module.request_source("CP1")
		self.request.insert.assert_not_called()

	def test_store_transfer_rejects_a_different_serial(self):
		requested = Row(parent="MR1", item_code="PLATE", from_warehouse="STORE", warehouse="CUT")
		header = Row(custom_cutting_plan="CP1", custom_cutting_serial="SER1", custom_cutting_batch="B1")
		frappe.db.get_value.side_effect = lambda dt, *args, **kwargs: requested if dt == "Material Request Item" else header
		row = Row(material_request_item="MRI1", material_request="MR1", item_code="PLATE", s_warehouse="STORE", t_warehouse="CUT", serial_no="OTHER", batch_no="B1")
		with self.assertRaisesRegex(ValueError, "serial"):
			module.validate_source_transfer(Row(items=[row]))
		row.serial_no = "SER1"
		module.validate_source_transfer(Row(items=[row]))
		row.t_warehouse = "OTHER"
		with self.assertRaisesRegex(ValueError, "warehouses"):
			module.validate_source_transfer(Row(items=[row]))

	def test_acknowledgement_requires_transfer_and_current_serial_location(self):
		request = Row(name="MR1", docstatus=1, custom_cutting_plan="CP1", custom_cutting_serial="SER1", per_ordered=0)
		receipt = Row(name="REC1", flags=Row(), insert=Mock())
		frappe.new_doc.return_value = receipt
		frappe.get_doc.side_effect = lambda doctype, name: {"Cutting Plan": self.plan, "Material Request": request, "Serial No": self.serial}[doctype]
		with self.assertRaisesRegex(ValueError, "complete the source transfer"):
			module.acknowledge_source("CP1", "MR1")
		request.per_ordered = 100
		with self.assertRaisesRegex(ValueError, "not currently"):
			module.acknowledge_source("CP1", "MR1")
		self.serial.warehouse = "CUT"
		self.assertEqual(module.acknowledge_source("CP1", "MR1")["name"], "REC1")
		self.assertEqual(receipt.received_by, "operator@example.com")
		receipt.insert.assert_called_once_with(ignore_permissions=True)


if __name__ == "__main__":
	unittest.main()
