import ast
import pathlib
import unittest
from types import SimpleNamespace
from unittest.mock import Mock

source = pathlib.Path('erpnext_ui/quality_inspection.py').read_text()
tree = ast.parse(source)
names = {'_has_submitted_incoming', 'validate_incoming_duplicate'}
nodes = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in names]
frappe = SimpleNamespace(db=SimpleNamespace(sql=Mock(return_value=[]), get_value=Mock(return_value='PR-1')), throw=Mock(side_effect=ValueError))
namespace = {'frappe': frappe, '_': lambda text: text, 'INCOMING_REFERENCE_TYPES': {'Purchase Receipt', 'Purchase Invoice', 'Subcontracting Receipt'}}
exec(compile(ast.Module(body=nodes, type_ignores=[]), '<quality>', 'exec'), namespace)

class Doc(dict):
    __getattr__ = dict.__getitem__

class TestIncomingDuplicates(unittest.TestCase):
    def setUp(self):
        frappe.db.sql.reset_mock(return_value=True)
        frappe.db.sql.return_value = []
        frappe.db.get_value.reset_mock(return_value=True)
        frappe.db.get_value.return_value = 'PR-1'
        frappe.throw.reset_mock()

    def test_tracking_identity_and_reference_are_scoped(self):
        check = namespace['_has_submitted_incoming']
        check('Purchase Receipt', 'PR-1', 'ITEM', 'SER-1', 'BATCH', lock=True)
        query, values = frappe.db.sql.call_args.args
        self.assertIn('item_serial_no = %s', query)
        self.assertTrue(query.endswith('for update'))
        self.assertEqual(values, ['Purchase Receipt', 'PR-1', 'ITEM', '', 'SER-1'])
        check('Purchase Receipt', 'PR-1', 'ITEM', batch_no='BATCH')
        self.assertIn('batch_no = %s', frappe.db.sql.call_args.args[0])
        check('Purchase Receipt', 'PR-1', 'ITEM')
        self.assertIn("coalesce(batch_no, '') = ''", frappe.db.sql.call_args.args[0])

    def test_submit_locks_reference_and_rejects_duplicate(self):
        doc = Doc(inspection_type='Incoming', reference_type='Purchase Receipt', reference_name='PR-1', item_code='ITEM', item_serial_no='SER-1', batch_no='', name='QI-2')
        frappe.db.sql.return_value = [('QI-1',)]
        with self.assertRaises(ValueError):
            namespace['validate_incoming_duplicate'](doc)
        frappe.db.get_value.assert_called_once_with('Purchase Receipt', 'PR-1', 'name', for_update=True)
        self.assertTrue(frappe.db.sql.call_args.args[0].endswith('for update'))
        self.assertIn('QI-2', frappe.db.sql.call_args.args[1])

    def test_other_inspection_types_not_blocked(self):
        namespace['validate_incoming_duplicate'](Doc(inspection_type='Outgoing'))
        frappe.db.sql.assert_not_called()

if __name__ == '__main__':
    unittest.main()
