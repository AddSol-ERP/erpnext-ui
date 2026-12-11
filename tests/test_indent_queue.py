"""Store queue returns outstanding lines only from readable requests."""
import ast
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

class Row(dict):
    __getattr__ = dict.get

source = Path(__file__).resolve().parents[1] / 'erpnext_ui/api.py'
tree = ast.parse(source.read_text())
function = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == 'get_indent_queue')
function.decorator_list = []
module = ast.fix_missing_locations(ast.Module(body=[function], type_ignores=[]))
frappe = SimpleNamespace(has_permission=Mock(), get_list=Mock(), get_all=Mock(), get_meta=Mock(), throw=Mock(), PermissionError=PermissionError)
namespace = {'frappe': frappe, 'flt': lambda value: float(value or 0)}
exec(compile(module, str(source), 'exec'), namespace)

class QueueTests(unittest.TestCase):
    def setUp(self):
        frappe.get_all.reset_mock()
        frappe.get_list.reset_mock()
        frappe.has_permission.side_effect = lambda doctype, action, doc=None: doc != 'HIDDEN'
        frappe.get_meta.return_value.has_field.return_value = False
        frappe.get_list.return_value = [Row(name='PENDING', material_request_type='Material Transfer'), Row(name='DONE', material_request_type='Material Issue'), Row(name='HIDDEN', material_request_type='Material Issue')]
        self.items = [Row(name='A', parent='PENDING', item_code='ITEM', item_name='Item', project='P1', stock_qty=2, ordered_qty=1.9999, uom='Kg', stock_uom='Kg', warehouse='WIP', from_warehouse='STORE'), Row(name='B', parent='DONE', stock_qty=1, ordered_qty=1)]
        self.bins = [Row(name='BIN-1', item_code='ITEM', warehouse='STORE', actual_qty=0.00005)]
        frappe.get_all.side_effect = lambda doctype, **kwargs: self.items if doctype == 'Material Request Item' else self.bins

    def test_only_readable_outstanding_requests_and_precision(self):
        result = namespace['get_indent_queue']()
        self.assertEqual(result['total'], 1)
        self.assertEqual(result['requests'][0]['items'][0]['outstanding_qty'], 0.0001)
        self.assertEqual(result['requests'][0]['items'][0]['warehouse'], 'STORE')
        self.assertEqual(result['requests'][0]['items'][0]['warehouse_stock_qty'], 0.00005)
        self.assertNotIn('HIDDEN', frappe.get_all.call_args_list[0].kwargs['filters']['parent'][1])
        self.assertEqual(frappe.get_list.call_args.kwargs['limit_page_length'], 0)

    def test_unreadable_stock_is_unknown_and_does_not_hide_request(self):
        frappe.has_permission.side_effect = lambda doctype, action, doc=None: doc != 'HIDDEN' and not (doctype == 'Bin' and doc == 'BIN-1')
        result = namespace['get_indent_queue']()
        self.assertIsNone(result['requests'][0]['items'][0]['warehouse_stock_qty'])

    def test_missing_bin_means_zero_when_stock_is_readable(self):
        self.bins = []
        result = namespace['get_indent_queue']()
        self.assertEqual(result['requests'][0]['items'][0]['warehouse_stock_qty'], 0)

    def test_no_bin_permission_does_not_hide_queue(self):
        frappe.has_permission.side_effect = lambda doctype, action, doc=None: doctype != 'Bin' and doc != 'HIDDEN'
        result = namespace['get_indent_queue']()
        self.assertEqual(result['total'], 1)
        self.assertIsNone(result['requests'][0]['items'][0]['warehouse_stock_qty'])
