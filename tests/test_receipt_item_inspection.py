"""Check the item metadata used to gate purchase receipt inspections."""
import ast
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock


def item_uom_function(frappe):
    source = Path(__file__).parents[1] / "erpnext_ui" / "api.py"
    tree = ast.parse(source.read_text())
    node = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == "get_item_uom_options")
    node.decorator_list = []
    module = ast.fix_missing_locations(ast.Module(body=[node], type_ignores=[]))
    namespace = {"frappe": frappe, "cint": lambda value: int(value or 0)}
    exec(compile(module, str(source), "exec"), namespace)
    return namespace["get_item_uom_options"]


class ReceiptItemInspectionTests(unittest.TestCase):
    def setUp(self):
        self.frappe = SimpleNamespace()
        self.frappe.PermissionError = PermissionError
        self.frappe.has_permission = Mock(return_value=True)
        self.frappe.throw = Mock(side_effect=lambda message, *args: (_ for _ in ()).throw((args[0] if args else ValueError)(message)))
        self.frappe.get_all = Mock(side_effect=lambda doctype, **kwargs: [SimpleNamespace(uom="Kg")] if doctype == "UOM Conversion Detail" else [SimpleNamespace(name="Kg", must_be_whole_number=0)])
        self.frappe.db = SimpleNamespace(get_value=Mock(side_effect=lambda doctype, item, field, **kwargs: "Kg" if field == "stock_uom" else {"inspection_required_before_purchase": 1}))
        self.lookup = item_uom_function(self.frappe)

    def test_metadata_exposes_purchase_inspection_setting(self):
        result = self.lookup("ITEM-1")
        self.assertEqual(result["inspection_required_before_purchase"], 1)
        self.assertIn("inspection_required_before_purchase", self.frappe.db.get_value.call_args.args[2])
        self.assertEqual(result["item_code"], "ITEM-1")

    def test_missing_setting_does_not_enable_inspection(self):
        self.frappe.db.get_value.side_effect = lambda doctype, item, field, **kwargs: "Kg" if field == "stock_uom" else {}
        self.assertEqual(self.lookup("ITEM-1")["inspection_required_before_purchase"], 0)

    def test_item_read_permission_is_required(self):
        self.frappe.has_permission.return_value = False
        with self.assertRaises(PermissionError):
            self.lookup("ITEM-1")
        self.frappe.db.get_value.assert_not_called()


if __name__ == "__main__":
    unittest.main()
