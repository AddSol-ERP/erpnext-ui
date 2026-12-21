"""Board source respects parent permissions and active BOM membership."""

import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

frappe = types.ModuleType("frappe")
frappe.whitelist = lambda: lambda fn: fn
frappe.has_permission = Mock(return_value=True)
frappe.get_list = Mock()
frappe.get_doc = Mock()
frappe.parse_json = Mock()
spec = importlib.util.spec_from_file_location(
	"finished_goods_board_tested", Path(__file__).resolve().parents[1] / "erpnext_ui/finished_goods_board.py"
)
board = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {"frappe": frappe}):
	spec.loader.exec_module(board)


class Doc(dict):
	__getattr__ = dict.get


class BoardTests(unittest.TestCase):
	def setUp(self):
		frappe.has_permission.reset_mock(return_value=True, side_effect=True)
		frappe.get_list.reset_mock(side_effect=True)
		frappe.get_doc.reset_mock(side_effect=True)
		frappe.parse_json.reset_mock(side_effect=True)

	def test_only_visible_parents_are_read(self):
		frappe.get_list.return_value = [Doc(name="visible"), Doc(name="hidden")]
		frappe.get_doc.side_effect = lambda _doctype, name: Doc(name=name)
		frappe.has_permission.side_effect = lambda _doctype, _action, doc=None, **_kwargs: not doc or doc.name != "hidden"
		self.assertEqual([doc.name for doc in board._documents("Work Order", {})], ["visible"])

	def test_sales_lines_require_same_company_active_bom(self):
		docs = {
			"Work Order": [], "Job Card": [], "Production Plan": [],
			"BOM": [Doc(item="FG", company="A")],
			"Sales Order": [Doc(name="SO", customer="C", company="A", project="P", items=[
				Doc(name="L1", item_code="FG", stock_qty=20, stock_uom="Nos"),
				Doc(name="L2", item_code="OTHER", stock_qty=10, stock_uom="Nos"),
			]), Doc(name="SO2", customer="C", company="B", items=[Doc(name="L3", item_code="FG")])],
		}
		with patch.object(board, "_documents", side_effect=lambda dt, _filters: docs[dt]):
			result = board.get_board()
		self.assertEqual([row["id"] for row in result["requirements"]], ["L1"])
		self.assertEqual(result["requirements"][0]["required_qty"], 20)

	def test_missing_read_permission_never_lists_documents(self):
		frappe.has_permission.return_value = False
		self.assertEqual(board._documents("Sales Order", {}), [])
		frappe.get_list.assert_not_called()

	def test_stock_omits_unreadable_warehouses_and_bins(self):
		frappe.parse_json.return_value = ["FG"]
		frappe.get_list.return_value = [
			Doc(name="B1", item_code="FG", warehouse="Visible", actual_qty=10, reserved_qty=2),
			Doc(name="B2", item_code="FG", warehouse="Hidden", actual_qty=15, reserved_qty=0),
			Doc(name="B3", item_code="FG", warehouse="Visible", actual_qty=20, reserved_qty=0),
		]
		frappe.has_permission.side_effect = lambda dt, _action, doc=None, **_kwargs: not (
			(dt == "Warehouse" and doc == "Hidden") or (dt == "Bin" and doc == "B3")
		)
		self.assertEqual(board.get_item_stock('["FG"]'), {"FG": [{"warehouse": "Visible", "actual_qty": 10, "reserved_qty": 2}]})


if __name__ == "__main__":
	unittest.main()
