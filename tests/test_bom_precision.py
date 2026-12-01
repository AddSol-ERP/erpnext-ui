"""BOM table precision is resolved by Frappe rather than hardcoded."""

import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


class BomPrecisionTests(unittest.TestCase):
	def test_field_precision_and_currency_are_delegated_to_frappe(self):
		frappe = types.ModuleType("frappe")
		frappe.has_permission = Mock()
		frappe.throw = Mock(side_effect=ValueError)
		frappe.get_meta = Mock(return_value=types.SimpleNamespace(fields=[
			types.SimpleNamespace(fieldname="amount", fieldtype="Currency"),
			types.SimpleNamespace(fieldname="qty", fieldtype="Float"),
			types.SimpleNamespace(fieldname="item_code", fieldtype="Link"),
		]))
		frappe.get_precision = Mock(side_effect=lambda doctype, name, currency: {"amount": 2, "qty": 3}[name])
		path = Path(__file__).resolve().parents[1] / "erpnext_ui/bom_precision.py"
		with patch.dict(sys.modules, {"frappe": frappe}):
			spec = importlib.util.spec_from_file_location("bom_precision_test", path)
			module = importlib.util.module_from_spec(spec)
			spec.loader.exec_module(module)
			self.assertEqual(module.table_precision("BOM Item", "INR"), {"amount": 2, "qty": 3})
			frappe.get_precision.assert_any_call("BOM Item", "amount", currency="INR")
			with self.assertRaises(ValueError):
				module.table_precision("User", "INR")


if __name__ == "__main__":
	unittest.main()
