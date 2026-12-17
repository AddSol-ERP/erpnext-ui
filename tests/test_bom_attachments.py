"""Row attachment scope cannot escape a permission-checked BOM parent."""

import ast
import re
import types
import unittest
from pathlib import Path
from unittest.mock import Mock


class BomAttachmentTests(unittest.TestCase):
	def setUp(self):
		tree = ast.parse((Path(__file__).resolve().parents[1] / "erpnext_ui/ui_documents.py").read_text())
		functions = [
			node
			for node in tree.body
			if isinstance(node, ast.FunctionDef)
			and node.name in ("_validate_bom_item_scope", "_validate_schedule_item_scope", "_validate_work_order_operation_scope", "get_schedule_attachment_counts", "list_document_attachments")
		]
		for node in functions:
			node.decorator_list = []
		self.frappe = types.SimpleNamespace(
			db=Mock(),
			has_permission=Mock(return_value=True),
			get_all=Mock(return_value=[]),
			throw=Mock(side_effect=PermissionError),
			PermissionError=PermissionError,
		)
		self.frappe.db.has_column.return_value = True
		self.frappe.db.exists.return_value = True
		self.ctx = {
			"frappe": self.frappe,
			"_": lambda x: x,
			"_attachment_types": Mock(return_value={"BOM_FILE": {}}),
			"DOCUMENT_KEY_PATTERN": re.compile(r"^\[([^\]]+)\]"),
		}
		exec(compile(ast.Module(body=functions, type_ignores=[]), "<attachments>", "exec"), self.ctx)

	def test_row_must_belong_to_requested_parent(self):
		self.ctx["_validate_bom_item_scope"]("BOM", "BOM-1", "ROW-1")
		self.frappe.db.exists.assert_called_once_with(
			"BOM Item", {"name": "ROW-1", "parent": "BOM-1", "parenttype": "BOM", "parentfield": "items"}
		)
		self.frappe.db.exists.return_value = False
		with self.assertRaises(PermissionError):
			self.ctx["_validate_bom_item_scope"]("BOM", "BOM-OTHER", "ROW-1")

	def test_non_bom_row_scope_rejected(self):
		with self.assertRaises(PermissionError):
			self.ctx["_validate_bom_item_scope"]("Purchase Order", "PO-1", "ROW-1")

	def test_missing_column_fails_closed_for_row_uploads(self):
		self.frappe.db.has_column.return_value = False
		with self.assertRaises(PermissionError):
			self.ctx["_validate_bom_item_scope"]("BOM", "BOM-1", "ROW-1")

	def test_list_is_scoped_to_row(self):
		self.ctx["list_document_attachments"]("BOM", "BOM-1", "ROW-1")
		self.assertEqual(self.frappe.get_all.call_args.kwargs["filters"]["ui_bom_item"], "ROW-1")

	def test_full_bom_files_are_separate_from_row_files(self):
		self.ctx["list_document_attachments"]("BOM", "BOM-1")
		self.assertEqual(self.frappe.get_all.call_args.kwargs["filters"]["ui_bom_item"], ["is", "not set"])

	def test_parent_read_denial_prevents_file_query(self):
		self.frappe.has_permission.return_value = False
		with self.assertRaises(PermissionError):
			self.ctx["list_document_attachments"]("BOM", "BOM-1", "ROW-1")
		self.frappe.get_all.assert_not_called()

	def test_schedule_row_scope_checks_parent_and_separates_plan_files(self):
		self.ctx["_validate_schedule_item_scope"]("Operation Schedule Plan", "OSP-1", "ROW-1")
		self.frappe.db.exists.assert_called_with("Operation Schedule Plan Item", {"name": "ROW-1", "parent": "OSP-1", "parenttype": "Operation Schedule Plan", "parentfield": "schedule_items"})
		self.ctx["list_document_attachments"]("Operation Schedule Plan", "OSP-1", schedule_item="ROW-1")
		self.assertEqual(self.frappe.get_all.call_args.kwargs["filters"], {"attached_to_doctype": "Operation Schedule Plan Item", "attached_to_name": "ROW-1"})
		self.ctx["list_document_attachments"]("Operation Schedule Plan", "OSP-1")
		self.assertEqual(self.frappe.get_all.call_args.kwargs["filters"], {"attached_to_doctype": "Operation Schedule Plan", "attached_to_name": "OSP-1"})

	def test_schedule_scope_rejects_other_parents_or_missing_rows(self):
		with self.assertRaises(PermissionError):
			self.ctx["_validate_schedule_item_scope"]("BOM", "BOM-1", "ROW-1")
		self.frappe.db.exists.return_value = False
		with self.assertRaises(PermissionError):
			self.ctx["_validate_schedule_item_scope"]("Operation Schedule Plan", "OSP-2", "ROW-1")

	def test_work_order_operation_scoped_to_exact_parent(self):
		self.ctx["list_document_attachments"]("Work Order", "WO-1", operation_item="OP-1")
		self.frappe.db.exists.assert_called_with("Work Order Operation", {"name": "OP-1", "parent": "WO-1", "parenttype": "Work Order", "parentfield": "operations"})
		self.assertEqual(self.frappe.get_all.call_args.kwargs["filters"], {"attached_to_doctype": "Work Order Operation", "attached_to_name": "OP-1"})
		self.ctx["list_document_attachments"]("Work Order", "WO-1")
		self.assertEqual(self.frappe.get_all.call_args.kwargs["filters"], {"attached_to_doctype": "Work Order", "attached_to_name": "WO-1"})

	def test_work_order_operation_scope_rejects_wrong_parent(self):
		with self.assertRaises(PermissionError):
			self.ctx["_validate_work_order_operation_scope"]("BOM", "BOM-1", "OP-1")
		self.frappe.db.exists.return_value = False
		with self.assertRaises(PermissionError):
			self.ctx["_validate_work_order_operation_scope"]("Work Order", "WO-2", "OP-1")

	def test_plan_attachment_counts_respect_plan_access_and_row_identity(self):
		class Row(dict):
			__getattr__ = dict.get
		self.frappe.get_doc = Mock(return_value=Row(schedule_items=[Row(name="ROW-1")]))
		self.frappe.get_all.side_effect = [[Row(file_name="[BOM_FILE]1-plan.pdf")], [Row(file_name="[BOM_FILE]1-row.pdf", attached_to_name="ROW-1"), Row(file_name="[OTHER]ignored.pdf", attached_to_name="ROW-1")]]
		result = self.ctx["get_schedule_attachment_counts"]("OSP-1")
		self.assertEqual(result, {"plan": 1, "items": {"ROW-1": 1}})
		self.frappe.has_permission.assert_called_with("Operation Schedule Plan", "read", "OSP-1")
		self.assertEqual(self.frappe.get_all.call_args_list[1].kwargs["filters"]["attached_to_name"], ["in", ["ROW-1"]])
