"""Desk approval events inherit Job Card visibility and remain read-only."""

import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


class ApprovalEventPermissionTests(unittest.TestCase):
	def setUp(self):
		self.frappe = types.ModuleType("frappe")
		self.frappe.session = types.SimpleNamespace(user="reader@example.com")
		self.frappe.has_permission = Mock(side_effect=lambda doctype, permission, doc, user: doc == "JC-1")
		self.frappe.get_list = Mock(return_value=["JC-1", "JC-2"])
		self.frappe.db = types.SimpleNamespace(escape=lambda value: "'" + value.replace("'", "''") + "'")
		document = types.ModuleType("frappe.model.document")
		document.Document = object
		self.modules = patch.dict(sys.modules, {"frappe": self.frappe, "frappe.model": types.ModuleType("frappe.model"), "frappe.model.document": document})
		self.modules.start()
		self.addCleanup(self.modules.stop)
		path = Path(__file__).resolve().parents[1] / "erpnext_ui/addsol_erpnext_ui/doctype/ui_operation_approval_event/ui_operation_approval_event.py"
		spec = importlib.util.spec_from_file_location("approval_event_permissions_test", path)
		self.module = importlib.util.module_from_spec(spec)
		spec.loader.exec_module(self.module)

	def test_record_access_requires_readable_job_card(self):
		self.assertTrue(self.module.has_permission({"job_card": "JC-1"}, "read"))
		self.assertFalse(self.module.has_permission({"job_card": "JC-2"}, "read"))
		self.assertFalse(self.module.has_permission({"job_card": "JC-1"}, "write"))
		self.assertFalse(self.module.has_permission({"job_card": "JC-1"}, "read", user="Guest"))

	def test_list_only_includes_permitted_cards_and_fails_closed(self):
		self.assertEqual(self.module.permission_query_conditions(), "`tabUI Operation Approval Event`.`job_card` in ('JC-1')")
		self.frappe.get_list.side_effect = PermissionError("denied")
		self.assertEqual(self.module.permission_query_conditions(), "1=0")


if __name__ == "__main__":
	unittest.main()
