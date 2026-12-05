"""Tests for the atomic Cutting Plan attachment creation endpoint."""

import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


class Flags(dict):
    __getattr__ = dict.get
    __setattr__ = dict.__setitem__


frappe = types.ModuleType("frappe")
frappe.whitelist = lambda **kwargs: lambda func: func
frappe.throw = lambda message: (_ for _ in ()).throw(ValueError(message))
frappe.has_permission = Mock()
frappe.parse_json = lambda value: value
frappe.flags = Flags()
frappe.request = types.SimpleNamespace(files={"file": object()})
frappe.get_doc = Mock()
uploader = types.ModuleType("erpnext_ui.ui_documents")
uploader.upload_document = Mock(return_value={"name": "FILE1"})
path = Path(__file__).resolve().parents[1] / "erpnext_ui/cutting_attachment.py"
spec = importlib.util.spec_from_file_location("cutting_attachment_under_test", path)
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe}):
    spec.loader.exec_module(module)


class CuttingAttachmentTests(unittest.TestCase):
    def setUp(self):
        frappe.flags.clear()
        frappe.request.files = {"file": object()}
        self.plan = Mock(name="plan")
        self.plan.name = "CP1"
        self.plan.as_dict.return_value = {"name": "CP1"}
        frappe.get_doc.reset_mock(return_value=True, side_effect=True)
        frappe.get_doc.return_value = self.plan
        uploader.upload_document.reset_mock(return_value=True, side_effect=True)
        uploader.upload_document.return_value = {"name": "FILE1"}
        self.modules = patch.dict(sys.modules, {"erpnext_ui.ui_documents": uploader})
        self.modules.start()
        self.addCleanup(self.modules.stop)

    def test_inserts_and_attaches_before_returning(self):
        result = module.create_with_attachment({"doctype": "Cutting Plan"})
        self.assertEqual(result["name"], "CP1")
        self.plan.insert.assert_called_once()
        uploader.upload_document.assert_called_once_with("Cutting Plan", "CP1", "CUTTING_DOCUMENT")
        self.assertFalse(frappe.flags.cutting_plan_attachment_create)

    def test_rejects_missing_file_and_existing_plan(self):
        frappe.request.files = {}
        with self.assertRaisesRegex(ValueError, "Attach a document"):
            module.create_with_attachment({"doctype": "Cutting Plan"})
        frappe.request.files = {"file": object()}
        with self.assertRaisesRegex(ValueError, "new draft"):
            module.create_with_attachment({"doctype": "Cutting Plan", "name": "CP1"})
        self.plan.insert.assert_not_called()

    def test_upload_error_propagates_and_clears_flag(self):
        uploader.upload_document.side_effect = ValueError("upload failed")
        with self.assertRaisesRegex(ValueError, "upload failed"):
            module.create_with_attachment({"doctype": "Cutting Plan"})
        self.assertFalse(frappe.flags.cutting_plan_attachment_create)


if __name__ == "__main__":
    unittest.main()
