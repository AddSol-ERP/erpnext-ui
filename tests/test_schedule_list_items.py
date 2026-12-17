"""Schedule list item names must be resolved through permitted parent orders."""
import ast
import types
import unittest
from pathlib import Path
from unittest.mock import Mock


class Row(dict):
    __getattr__ = dict.get


class ScheduleListItemsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        path = Path(__file__).resolve().parents[1] / "erpnext_ui/operation_planning.py"
        function = next(node for node in ast.parse(path.read_text()).body if isinstance(node, ast.FunctionDef) and node.name == "get_schedule_list_production_items")
        function.decorator_list = []
        cls.frappe = types.SimpleNamespace(PermissionError=PermissionError, DoesNotExistError=KeyError,
            has_permission=Mock(), get_list=Mock(), get_doc=Mock(),
            throw=lambda message: (_ for _ in ()).throw(ValueError(message)))
        namespace = {"frappe": cls.frappe}
        exec(compile(ast.fix_missing_locations(ast.Module(body=[function], type_ignores=[])), str(path), "exec"), namespace)
        cls.lookup = staticmethod(namespace[function.name])

    def test_resolves_only_lines_from_visible_plans_and_readable_orders(self):
        allowed = Row(name="P1", sales_order="SO1", sales_order_item="L1")
        denied = Row(name="P2", sales_order="SO2", sales_order_item="L2")
        invalid = Row(name="P3", sales_order="SO1", sales_order_item="OTHER")
        self.frappe.get_list.return_value = [allowed, denied, invalid]
        order = types.SimpleNamespace(items=[Row(name="L1", item_code="TANK", item_name="Tank")], check_permission=Mock())
        inaccessible = types.SimpleNamespace(check_permission=Mock(side_effect=PermissionError()))
        self.frappe.get_doc.side_effect = lambda _doctype, name: {"SO1": order, "SO2": inaccessible}[name]
        self.assertEqual(self.lookup('["P1", "P2", "P3", "INACCESSIBLE"]'), {"P1": {"item_code": "TANK", "item_name": "Tank"}})
        self.frappe.get_list.assert_called_with("Operation Schedule Plan", filters={"name": ["in", ["P1", "P2", "P3", "INACCESSIBLE"]]}, fields=["name", "sales_order", "sales_order_item"], limit_page_length=4)

    def test_rejects_unbounded_request(self):
        with self.assertRaises(ValueError):
            self.lookup(["PLAN"] * 101)


if __name__ == "__main__":
    unittest.main()
