"""The preview must check access and never persist validation side effects."""
import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


class ReceiptPreviewTests(unittest.TestCase):
    def setUp(self):
        self.frappe = types.ModuleType("frappe")
        self.frappe.whitelist = lambda **kwargs: lambda fn: fn
        self.frappe.parse_json = lambda value: dict(value)
        self.frappe.has_permission = Mock()
        self.frappe.db = Mock()
        self.receipt = Mock()
        self.receipt.net_total = 100
        self.receipt.total_taxes_and_charges = 18
        self.receipt.grand_total = 118
        self.receipt.rounded_total = 118
        self.receipt.taxes = []
        self.receipt.items = [Mock(rate=10, amount=100, get=Mock(side_effect=lambda field: {"custom_chargeable_qty": 50, "custom_pricing_uom": "Kg", "custom_pricing_snapshot": '{"chargeable_qty": 50}'}.get(field)))]
        self.receipt.base_grand_total = 118
        self.stored = Mock()
        self.frappe.get_doc = Mock(side_effect=lambda *args: self.stored if len(args) == 2 else self.receipt)
        spec = importlib.util.spec_from_file_location("receipt_preview_test", Path(__file__).parents[1] / "erpnext_ui/purchase_receipt_totals.py")
        self.module = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, {"frappe": self.frappe}):
            spec.loader.exec_module(self.module)

    def test_new_receipt_checks_create_and_calculates_once(self):
        result = self.module.preview({"items": []})
        self.frappe.has_permission.assert_called_once_with("Purchase Receipt", ptype="create", throw=True)
        self.receipt.check_permission.assert_called_once_with("create")
        self.assertEqual(self.receipt._action, "save")
        self.assertEqual([call.args[0] for call in self.receipt.run_method.call_args_list], ["before_validate", "validate"])
        self.frappe.db.rollback.assert_called_once_with(save_point="receipt_preview")
        self.assertEqual(result["grand_total"], 118)
        self.assertEqual(result["base_grand_total"], 118)
        self.assertEqual(result["items"], [{"rate": 10, "amount": 100, "custom_chargeable_qty": 50, "custom_pricing_uom": "Kg", "custom_pricing_snapshot": '{"chargeable_qty": 50}'}])

    def test_existing_receipt_requires_write_permission(self):
        self.module.preview({"items": []}, name="PR-1")
        self.stored.check_permission.assert_called_once_with("write")
        self.assertEqual(self.receipt.name, "PR-1")
        self.receipt.load_doc_before_save.assert_called_once()
        self.frappe.has_permission.assert_not_called()

    def test_validation_error_rolls_back(self):
        self.receipt.run_method.side_effect = ValueError("invalid tax")
        with self.assertRaisesRegex(ValueError, "invalid tax"):
            self.module.preview({"items": []})
        self.frappe.db.rollback.assert_called_once_with(save_point="receipt_preview")

    def test_forces_receipt_doctype(self):
        self.module.preview({"doctype": "Purchase Invoice"})
        self.assertEqual(self.frappe.get_doc.call_args.args[0]["doctype"], "Purchase Receipt")


if __name__ == "__main__":
    unittest.main()
