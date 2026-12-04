"""The ownership migration preserves existing document identities."""

import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

frappe = types.ModuleType("frappe")
frappe.db = Mock()
frappe.clear_cache = Mock()
frappe.throw = lambda message: (_ for _ in ()).throw(ValueError(message))
spec = importlib.util.spec_from_file_location("cutting_move_test", Path(__file__).resolve().parents[1] / "erpnext_ui/patches/v1_0/move_cutting_doctypes_to_ui.py")
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe}):
	spec.loader.exec_module(module)


class CuttingOwnershipTests(unittest.TestCase):
	def setUp(self):
		frappe.db.reset_mock(side_effect=True, return_value=True)
		frappe.clear_cache.reset_mock()

	def test_only_old_module_ownership_is_updated(self):
		frappe.db.get_value.side_effect = lambda dt, name, field: "Addsol Nl Custom" if name == "Cutting Plan" else None
		module.execute()
		frappe.db.set_value.assert_called_once_with("DocType", "Cutting Plan", "module", "Addsol Erpnext UI", update_modified=False)
		frappe.clear_cache.assert_called_once_with(doctype="Cutting Plan")

	def test_unrelated_doctype_ownership_is_rejected(self):
		frappe.db.get_value.return_value = "Other App"
		with self.assertRaisesRegex(ValueError, "already belongs"):
			module.execute()
		frappe.db.set_value.assert_not_called()


if __name__ == "__main__":
	unittest.main()
