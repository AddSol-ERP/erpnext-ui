import importlib.util
import sys
import types
import unittest
from unittest.mock import Mock, patch

frappe = types.ModuleType('frappe')
frappe._ = lambda value: value
frappe.whitelist = lambda *args, **kwargs: lambda fn: fn
frappe.DoesNotExistError = type('DoesNotExistError', (Exception,), {})
frappe.PermissionError = type('PermissionError', (Exception,), {})
frappe.throw = Mock(side_effect=lambda message, error=ValueError: (_ for _ in ()).throw(error(message)))
frappe.db = types.SimpleNamespace(sql=Mock())
frappe.session = types.SimpleNamespace(user='worker@example.com')
frappe.get_doc = Mock()
utils = types.ModuleType('frappe.utils')
utils.cint = lambda value: int(value or 0)
utils.now_datetime = lambda: 'now'
controller = types.ModuleType('frappe.core.doctype.activity_log.activity_log')
controller.ActivityLog = type('ActivityLog', (), {})
with patch.dict(sys.modules, {'frappe': frappe, 'frappe.utils': utils, 'frappe.core.doctype.activity_log.activity_log': controller}):
    spec = importlib.util.spec_from_file_location('job_card_activity_test', 'erpnext_ui/job_card_activity.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

class TestJobCardActivities(unittest.TestCase):
    def setUp(self):
        frappe.db.sql.reset_mock()
        frappe.get_doc.reset_mock(side_effect=True)
        frappe.throw.reset_mock()

    def test_retention_only_exempts_marked_job_card_activities(self):
        module.RetainedActivityLog.clear_old_logs(30)
        query, params = frappe.db.sql.call_args.args
        self.assertIn("coalesce(reference_doctype, '') = 'Job Card'", query)
        self.assertEqual(params, (30, module.SUBJECT))

    def test_scope_is_stable_and_per_activity(self):
        self.assertEqual(module._file_scope('A'), module._file_scope('A'))
        self.assertNotEqual(module._file_scope('A'), module._file_scope('B'))
        self.assertTrue(module._file_scope('A').startswith('job_activity_'))

    def test_unrelated_logs_cannot_be_used_for_attachments(self):
        frappe.get_doc.return_value = types.SimpleNamespace(subject='Login', reference_doctype='Job Card', reference_name='JC-1')
        with self.assertRaises(frappe.DoesNotExistError):
            module._activity('OTHER')

    def test_activity_access_checks_exact_job_card(self):
        entry = types.SimpleNamespace(subject=module.SUBJECT, reference_doctype='Job Card', reference_name='JC-1')
        card = types.SimpleNamespace(check_permission=Mock())
        frappe.get_doc.side_effect = [entry, card]
        self.assertIs(module._activity('LOG-1', 'write'), entry)
        card.check_permission.assert_called_once_with('write')

if __name__ == '__main__':
    unittest.main()
