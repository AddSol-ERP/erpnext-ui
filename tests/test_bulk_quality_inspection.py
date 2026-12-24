import ast
import pathlib
import unittest
from types import SimpleNamespace
from unittest.mock import Mock

source = pathlib.Path('erpnext_ui/quality_inspection.py').read_text()
node = next(n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef) and n.name == 'submit_serial_inspections')
node.decorator_list = []

class TestBulkQualityInspection(unittest.TestCase):
    def test_custom_fields_and_serials_are_saved_individually(self):
        reference = SimpleNamespace(get=lambda key: [{'item_code': 'ITEM', 'batch_no': 'BATCH', 'serial_no': 'S1\nS2'}] if key == 'items' else None, check_permission=Mock())
        created = []
        def get_doc(*args):
            if len(args) == 2:
                return reference
            doc = SimpleNamespace(name=f'QI-{len(created) + 1}', insert=Mock(), submit=Mock())
            created.append((args[0], doc))
            return doc
        frappe = SimpleNamespace(get_doc=get_doc, has_permission=Mock(), db=SimpleNamespace(get_value=Mock(return_value='PR-1')), throw=Mock(side_effect=ValueError))
        namespace = {'frappe': frappe, '_': lambda value: value, 'INCOMING_REFERENCE_TYPES': {'Purchase Receipt'}, 'get_field_catalog': lambda: [{'fieldname': 'custom_heat'}]}
        exec(compile(ast.Module(body=[node], type_ignores=[]), '<quality>', 'exec'), namespace)
        result = namespace['submit_serial_inspections']({'inspection_type': 'Incoming', 'reference_type': 'Purchase Receipt', 'reference_name': 'PR-1', 'item_code': 'ITEM', 'batch_no': 'BATCH', 'custom_heat': 'H1', 'docstatus': 1}, ['S1', 'S2'])
        self.assertEqual(result['names'], ['QI-1', 'QI-2'])
        self.assertEqual([data['item_serial_no'] for data, _ in created], ['S1', 'S2'])
        for data, doc in created:
            self.assertEqual(data['custom_heat'], 'H1')
            self.assertNotIn('docstatus', data)
            doc.insert.assert_called_once()
            doc.submit.assert_called_once()

if __name__ == '__main__':
    unittest.main()
