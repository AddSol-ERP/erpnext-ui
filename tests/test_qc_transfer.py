"""Verify QC requests create transfer lines and preserve inspected tracking."""

import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


class Record(dict):
	__getattr__ = dict.get
	__setattr__ = dict.__setitem__

	def check_permission(self, permission):
		self.setdefault("checked", []).append(permission)


class Request(Record):
	def __init__(self):
		super().__init__(name="MR-1", items=[])

	def append(self, field, value):
		self[field].append(value)

	def insert(self):
		self.inserted = True

	def submit(self):
		self.submitted = True


class QcTransferTests(unittest.TestCase):
	def setUp(self):
		self.frappe = types.ModuleType("frappe")
		self.frappe._ = lambda text: text
		self.frappe.whitelist = lambda **kwargs: lambda fn: fn
		self.frappe.throw = Mock(
			side_effect=lambda message, *args: (_ for _ in ()).throw(ValueError(message))
		)
		self.frappe.has_permission = Mock(return_value=True)
		self.frappe.get_meta = Mock(return_value=Record(has_field=lambda field: True))
		self.frappe.db = Record(sql=Mock(return_value=[]), get_value=Mock(return_value=None))
		self.qi = Record(
			name="QI-1",
			docstatus=1,
			inspection_type="Incoming",
			item_code="ITEM",
			item_serial_no="",
			batch_no="",
			company="Company",
		)
		self.item = Record(name="ITEM", stock_uom="Kg", has_serial_no=0, has_batch_no=0)
		self.request = Request()

		def get_doc(doctype, name):
			if doctype == "Quality Inspection":
				return self.qi
			if doctype == "Item":
				return self.item
			if doctype == "Warehouse":
				return Record(name=name, company="Company", is_group=0, disabled=0)
			raise AssertionError((doctype, name))

		self.frappe.get_doc = Mock(side_effect=get_doc)
		self.frappe.new_doc = Mock(return_value=self.request)
		util = types.ModuleType("frappe.utils")
		util.flt = lambda n: float(n or 0)
		util.nowdate = lambda: "2026-12-03"
		workflow = types.ModuleType("frappe.model.workflow")
		workflow.get_workflow_name = lambda dt: None
		stock = types.ModuleType("erpnext.stock.utils")
		stock.get_stock_balance = lambda item, warehouse: 10
		batch = types.ModuleType("erpnext.stock.doctype.batch.batch")
		batch.get_batch_qty = lambda **kwargs: 10
		self.modules = {
			"frappe": self.frappe,
			"frappe.utils": util,
			"frappe.model": types.ModuleType("frappe.model"),
			"frappe.model.workflow": workflow,
			"erpnext": types.ModuleType("erpnext"),
			"erpnext.stock": types.ModuleType("erpnext.stock"),
			"erpnext.stock.utils": stock,
			"erpnext.stock.doctype": types.ModuleType("erpnext.stock.doctype"),
			"erpnext.stock.doctype.batch": types.ModuleType("erpnext.stock.doctype.batch"),
			"erpnext.stock.doctype.batch.batch": batch,
		}
		spec = importlib.util.spec_from_file_location(
			"qc_transfer_test", Path(__file__).parents[1] / "erpnext_ui/qc_transfer.py"
		)
		self.module = importlib.util.module_from_spec(spec)
		with patch.dict(sys.modules, self.modules):
			spec.loader.exec_module(self.module)

	def create(self, **kwargs):
		params = dict(
			inspection="QI-1",
			source_warehouse="QC",
			accepted_warehouse="Accepted",
			rejected_warehouse="Rejected",
			accepted_qty=6,
			rejected_qty=4,
		)
		params.update(kwargs)
		with patch.dict(sys.modules, self.modules):
			return self.module.create_transfer_request(**params)

	def test_creates_submitted_request_with_two_separate_warehouses(self):
		self.assertEqual(self.create(), {"name": "MR-1"})
		self.assertTrue(self.request.inserted and self.request.submitted)
		self.assertEqual(self.request.custom_qc_inspection, "QI-1")
		self.assertEqual(
			[(row["qty"], row["from_warehouse"], row["warehouse"]) for row in self.request["items"]],
			[(6, "QC", "Accepted"), (4, "QC", "Rejected")],
		)
		self.assertEqual(self.qi.checked, ["read"])

	def test_company_defaults_only_include_accessible_active_warehouses_in_company(self):
		def get_value(doctype, name, field, **kwargs):
			if doctype == "Company":
				return {"custom_qc_accepted_warehouse": "Accepted", "custom_qc_rejected_warehouse": "Rejected"}[field]
			return Record(company="Company" if name == "Accepted" else "Another Company", is_group=0, disabled=0)
		self.frappe.db.get_value.side_effect = get_value
		self.assertEqual(self.module.get_warehouse_defaults("QC"), {"company": "Company", "accepted_warehouse": "Accepted", "rejected_warehouse": ""})
		self.frappe.has_permission.side_effect = lambda doctype, permission, name: name != "Accepted"
		self.assertEqual(self.module.get_warehouse_defaults("QC")["accepted_warehouse"], "")

	def test_cannot_request_more_than_available_or_negative_quantity(self):
		with self.assertRaisesRegex(ValueError, "exceeds"):
			self.create(accepted_qty=7, rejected_qty=4)
		with self.assertRaisesRegex(ValueError, "zero or greater"):
			self.create(accepted_qty=-1)
		self.assertFalse(self.request.get("inserted"))

	def test_duplicate_inspection_is_rejected(self):
		self.frappe.db.sql.side_effect = [[], [("MR-OLD",)]]
		with self.assertRaisesRegex(ValueError, "MR-OLD"):
			self.create()
		self.assertFalse(self.request.get("inserted"))

	def test_serial_inspection_cannot_be_split(self):
		self.item.has_serial_no = 1
		self.qi.item_serial_no = "SER-1"
		with self.assertRaisesRegex(ValueError, "one unit"):
			self.create(accepted_qty=0.5, rejected_qty=0.5)
		self.assertFalse(self.request.get("inserted"))

	def test_stock_entry_must_keep_the_inspected_batch_and_warehouses(self):
		request_row = Record(
			parent="MR-1",
			item_code="ITEM",
			from_warehouse="QC",
			warehouse="Accepted",
			custom_qc_batch="BATCH-1",
			custom_qc_serial="",
		)
		self.frappe.db.get_value.side_effect = lambda doctype, *args, **kwargs: (
			request_row
			if doctype == "Material Request Item"
			else Record(item_code="ITEM", batch_no="BATCH-1", item_serial_no="", docstatus=1)
			if doctype == "Quality Inspection"
			else "QI-1"
		)
		doc = Record(
			items=[
				Record(
					material_request_item="MRI-1",
					material_request="MR-1",
					item_code="ITEM",
					s_warehouse="QC",
					t_warehouse="Accepted",
					batch_no="BATCH-1",
				)
			]
		)
		self.module.validate_stock_entry(doc)
		doc["items"][0].batch_no = "OTHER"
		with self.assertRaisesRegex(ValueError, "inspected batch"):
			self.module.validate_stock_entry(doc)
		doc["items"][0].batch_no = "BATCH-1"
		doc["items"][0].t_warehouse = "OTHER"
		with self.assertRaisesRegex(ValueError, "warehouses"):
			self.module.validate_stock_entry(doc)

	def test_inspection_must_be_submitted(self):
		self.qi.docstatus = 0
		with self.assertRaisesRegex(ValueError, "Submit"):
			self.create()
		self.assertFalse(self.request.get("inserted"))


if __name__ == "__main__":
	unittest.main()
