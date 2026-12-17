"""Approval action authorization and job-card snapshot tests."""
import importlib.util
import io
from datetime import datetime
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

class Row(dict):
    __getattr__ = dict.get
    __setattr__ = dict.__setitem__
    def set(self, key, value): self[key] = value
    def check_permission(self, permission): pass
    def reload(self): pass

frappe = types.ModuleType("frappe")
frappe.PermissionError = PermissionError
frappe.throw = lambda message, *args: (_ for _ in ()).throw((args[0] if args else ValueError)(message))
frappe.db = Mock()
frappe.session = Row(user="user@example.com")
frappe.get_roles = Mock(return_value=[])
frappe.get_doc = Mock()
frappe.get_meta = Mock(return_value=Mock(has_field=Mock(return_value=False)))
utils = types.ModuleType("frappe.utils")
utils.now_datetime = lambda: "2026-11-27 10:00:00"
utils.get_datetime = lambda value: value if isinstance(value, datetime) else datetime.fromisoformat(value)
job_module = types.ModuleType("erpnext.manufacturing.doctype.job_card.job_card")
class NativeJobCard(Row):
    def validate(self): pass
    def get_doc_before_save(self): return self.get("_before")
    def append(self, key, value): self.setdefault(key, []).append(Row(value))
job_module.JobCard = NativeJobCard
modules = {"frappe": frappe, "frappe.utils": utils, job_module.__name__: job_module}
spec = importlib.util.spec_from_file_location("approval_actions_test", Path(__file__).resolve().parents[1] / "erpnext_ui/operation_approval.py")
actions = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, modules):
    spec.loader.exec_module(actions)

class ApprovalTests(unittest.TestCase):
    def setUp(self):
        frappe.db.reset_mock()
        frappe.get_roles.return_value = []
        frappe.get_doc.return_value = Row(name="JC1", docstatus=0, status="Open", custom_approval_stage="Before Start", custom_approval_role="Manager")
        self.record = patch.object(actions, "record_approval")
        self.record_mock = self.record.start()
        self.addCleanup(self.record.stop)

    def test_pending_queue_enforces_role_and_job_card_read_permission(self):
        frappe.get_roles.return_value = ["Inspector", "All"]
        allowed = Row(name="JC1", docstatus=0, status="Open", custom_approval_rules=[
            Row(name="R1", approval_role="Inspector", approval_point="After Work"),
            Row(name="R2", approval_role="Manager", approval_point="Before Start"),
            Row(name="R3", approval_role="Inspector", approved_by="someone"),
        ])
        allowed.has_permission = lambda permission: True
        denied = Row(name="JC2", custom_approval_rules=[Row(name="R4", approval_role="Inspector")])
        denied.has_permission = lambda permission: False
        frappe.get_list = Mock(return_value=[Row(name="JC1"), Row(name="JC2")])
        frappe.get_doc.side_effect = lambda doctype, name: {"JC1": allowed, "JC2": denied}[name]
        self.addCleanup(lambda: setattr(frappe.get_doc, "side_effect", None))
        with patch.object(actions, "work_recorded", return_value=False):
            result = actions.pending_approval_queue()
        self.assertEqual([item["rule_name"] for item in result], ["R1"])
        self.assertFalse(result[0]["ready"])

    def test_all_pending_queue_requires_manager(self):
        frappe.get_roles.return_value = ["Inspector"]
        with self.assertRaises(PermissionError):
            actions.pending_approval_queue("all")

    def test_project_queue_checks_project_permission_and_limits_cards(self):
        frappe.get_roles.return_value = ["Inspector"]
        project = Mock()
        allowed = Row(name="JC1", project="P1", status="Open", custom_approval_rules=[Row(name="R1", approval_role="Inspector", approval_point="Before Start")])
        other = Row(name="JC2", project="P2", status="Open", custom_approval_rules=[Row(name="R2", approval_role="Inspector", approval_point="Before Start")])
        allowed.has_permission = other.has_permission = lambda permission: True
        frappe.get_list = Mock(return_value=[Row(name="JC1"), Row(name="JC2")])
        frappe.get_doc.side_effect = lambda doctype, name: project if doctype == "Project" else {"JC1": allowed, "JC2": other}[name]
        self.addCleanup(lambda: setattr(frappe.get_doc, "side_effect", None))
        with patch.object(actions, "work_recorded", return_value=False):
            result = actions.pending_approval_queue(project="P1")
        project.check_permission.assert_called_once_with("read")
        self.assertEqual(frappe.get_list.call_args.kwargs["filters"]["project"], "P1")
        self.assertEqual([item["job_card"] for item in result], ["JC1"])
        project.check_permission.side_effect = PermissionError("denied")
        frappe.get_list.reset_mock()
        with self.assertRaises(PermissionError):
            actions.pending_approval_queue(project="P1")
        frappe.get_list.assert_not_called()

    def test_only_configured_role_can_approve(self):
        with self.assertRaises(PermissionError): actions.approve_job_card("JC1")
        frappe.db.set_value.assert_not_called()
        frappe.get_roles.return_value = ["Manager"]
        actions.approve_job_card("JC1")
        values = frappe.db.set_value.call_args.args[2]
        self.assertEqual(values["custom_approval_by"], "user@example.com")
        self.assertEqual(values["custom_approval_at"], "2026-11-27 10:00:00")
        self.record_mock.assert_called_once()

    def test_event_contains_rule_context_and_evidence(self):
        self.record.stop()
        event = Mock()
        frappe.get_doc.return_value = event
        actions.record_approval(Row(name="JC1", work_order="WO1", operation="Weld"),
            Row(name="R1", approval_point="After Work", perspective="Quality", instruction_snapshot="Inspect", approval_role="Inspector"),
            {"approved_by": "user@example.com", "approved_at": "2026-11-27 10:00:00", "approval_attachment": "FILE-1"}, "Checked")
        payload = frappe.get_doc.call_args.args[0]
        self.assertEqual((payload["job_card"], payload["rule_reference"], payload["attachment"], payload["remark"]), ("JC1", "R1", "FILE-1", "Checked"))
        event.insert.assert_called_once_with(ignore_permissions=True)

    def test_history_checks_parent_read_permission(self):
        card = Mock(name="card")
        card.name = "JC1"
        frappe.get_doc.return_value = card
        frappe.get_all = Mock(return_value=[])
        self.assertEqual(actions.approval_history("JC1"), [])
        card.check_permission.assert_called_once_with("read")
        self.assertEqual(frappe.get_all.call_args.kwargs["filters"], {"job_card": "JC1"})

    def test_history_does_not_query_events_without_job_card_permission(self):
        card = Mock()
        card.check_permission.side_effect = PermissionError("read")
        frappe.get_doc.return_value = card
        frappe.get_all = Mock()
        with self.assertRaises(PermissionError):
            actions.approval_history("JC1")
        frappe.get_all.assert_not_called()

    def test_rejected_approval_does_not_create_an_event(self):
        with self.assertRaises(PermissionError):
            actions.approve_job_card("JC1")
        self.record_mock.assert_not_called()

    def test_required_attachment_is_snapshotted_from_work_order(self):
        rule = Row(operation_row="OP1", approval_point="Before Start", attachment_required=1)
        frappe.get_doc.return_value = Row(custom_approval_rules=[rule])
        frappe.db.get_value.return_value = None
        card = actions.ApprovalJobCard(work_order="WO1", operation_id="OP1")
        card.before_insert()
        self.assertEqual(card.custom_approval_rules[0].attachment_required, 1)

    def test_cutting_setting_is_snapshotted_from_operation(self):
        card = actions.ApprovalJobCard(operation="Cutting")
        with patch.object(frappe, "get_meta", return_value=Mock(has_field=Mock(return_value=True))), patch.object(frappe.db, "get_value", return_value=1):
            card.before_insert()
        self.assertEqual(card.custom_cutting_required, 1)

    def test_cutting_setting_cannot_be_forged_on_existing_card(self):
        old = Row(docstatus=0, status="Open", custom_cutting_required=0, custom_approval_rules=[], work_order="WO1", operation_id="OP1")
        card = actions.ApprovalJobCard(old)
        card._before = old
        card.flags = Row()
        card.custom_cutting_required = 1
        with self.assertRaisesRegex(ValueError, "cutting eligibility"):
            card.validate()

    def test_cutting_eligibility_requires_manager_and_active_card(self):
        card = Row(name="JC1", docstatus=0, status="Open", flags=Row())
        card.save = Mock()
        frappe.get_doc.return_value = card
        with patch.object(frappe, "get_meta", return_value=Mock(has_field=Mock(return_value=True))):
            frappe.get_roles.return_value = []
            with self.assertRaises(PermissionError):
                actions.set_cutting_eligibility("JC1", 1)
            frappe.get_roles.return_value = ["Manufacturing Manager"]
            self.assertEqual(actions.set_cutting_eligibility("JC1", 1), {"cutting_required": 1})
            self.assertTrue(card.flags.allow_cutting_change)
            card.status = "Completed"
            with self.assertRaisesRegex(ValueError, "completed or cancelled"):
                actions.set_cutting_eligibility("JC1", 0)

    def test_cannot_approve_twice(self):
        frappe.get_doc.return_value.custom_approval_by = "other@example.com"
        with self.assertRaisesRegex(ValueError, "already been approved"): actions.approve_job_card("JC1")
        frappe.db.set_value.assert_not_called()

    def test_each_rule_requires_its_own_role_and_after_work_record(self):
        rule = Row(name="RULE1", approval_point="After Work", approval_role="Inspector")
        card = frappe.get_doc.return_value
        card.custom_approval_rules = [rule]
        card.time_logs = []
        card.for_quantity = 2
        with self.assertRaises(PermissionError): actions.approve_job_card("JC1", "RULE1")
        frappe.get_roles.return_value = ["Inspector"]
        with self.assertRaisesRegex(ValueError, "Record and finish the work"):
            actions.approve_job_card("JC1", "RULE1")
        card.time_logs = [Row(to_time="2026-11-27 09:00:00", completed_qty=2)]
        actions.approve_job_card("JC1", "RULE1")
        self.assertEqual(frappe.db.set_value.call_args.args[:2], ("UI Operation Approval Rule", "RULE1"))

    def test_required_attachment_is_checked_per_rule_before_approval(self):
        rule = Row(name="RULE1", approval_point="Before Start", approval_role="Inspector", attachment_required=1)
        frappe.get_doc.return_value.custom_approval_rules = [rule]
        frappe.get_roles.return_value = ["Inspector"]
        with self.assertRaisesRegex(ValueError, "Attach a file"):
            actions.approve_job_card("JC1", "RULE1")
        frappe.db.set_value.assert_not_called()
        uploader = Row(filename="report.pdf", stream=io.BytesIO(b"report"))
        file_manager = types.ModuleType("frappe.utils.file_manager")
        file_manager.save_file = Mock(return_value=Row(name="FILE-1"))
        with patch.dict(sys.modules, {"frappe.utils.file_manager": file_manager}):
            actions.approve_job_card("JC1", "RULE1", uploader)
        file_manager.save_file.assert_called_once_with("report.pdf", b"report", "Job Card", "JC1", is_private=1)
        self.assertEqual(frappe.db.set_value.call_args.args[2]["approval_attachment"], "FILE-1")
        self.assertEqual(self.record_mock.call_args.args[2]["approval_attachment"], "FILE-1")

    def test_invalid_attachment_does_not_approve(self):
        rule = Row(name="RULE1", approval_point="Before Start", approval_role="Inspector", attachment_required=1)
        frappe.get_doc.return_value.custom_approval_rules = [rule]
        frappe.get_roles.return_value = ["Inspector"]
        with self.assertRaisesRegex(ValueError, "non-empty"):
            actions.approve_job_card("JC1", "RULE1", Row(filename="empty.pdf", stream=io.BytesIO(b"")))
        frappe.db.set_value.assert_not_called()

    def test_required_evidence_accepts_a_link_and_records_its_file(self):
        rule = Row(name="RULE1", approval_point="Before Start", approval_role="Inspector", attachment_required=1)
        card = frappe.get_doc.return_value
        card.custom_approval_rules = [rule]
        frappe.get_roles.return_value = ["Inspector"]
        linked_file = Mock(name="attachment")
        linked_file.name = "FILE-LINK"
        with patch.object(frappe, "get_doc", side_effect=[card, linked_file]) as get_doc:
            actions.approve_job_card("JC1", "RULE1", evidence_url="https://example.com/report")
        self.assertEqual(get_doc.call_args.args[0]["attached_to_name"], "JC1")
        linked_file.insert.assert_called_once_with(ignore_permissions=True)
        self.assertEqual(frappe.db.set_value.call_args.args[2]["approval_attachment"], "FILE-LINK")

    def test_invalid_evidence_link_cannot_approve(self):
        rule = Row(name="RULE1", approval_point="Before Start", approval_role="Inspector", attachment_required=1)
        frappe.get_doc.return_value.custom_approval_rules = [rule]
        frappe.get_roles.return_value = ["Inspector"]
        for url in ("javascript:alert(1)", "https://user:password@example.com", "https://example.com/a b"):
            with self.assertRaisesRegex(ValueError, "valid HTTP"):
                actions.approve_job_card("JC1", "RULE1", evidence_url=url)
        frappe.db.set_value.assert_not_called()

    def test_unauthorized_user_cannot_store_attachment(self):
        rule = Row(name="RULE1", approval_point="Before Start", approval_role="Inspector", attachment_required=1)
        frappe.get_doc.return_value.custom_approval_rules = [rule]
        uploader = Row(filename="report.pdf", stream=io.BytesIO(b"report"))
        file_manager = types.ModuleType("frappe.utils.file_manager")
        file_manager.save_file = Mock()
        with patch.dict(sys.modules, {"frappe.utils.file_manager": file_manager}), self.assertRaises(PermissionError):
            actions.approve_job_card("JC1", "RULE1", uploader)
        file_manager.save_file.assert_not_called()
        frappe.db.set_value.assert_not_called()

    def test_optional_attachment_rule_approves_without_file(self):
        rule = Row(name="RULE1", approval_point="Before Start", approval_role="Inspector", attachment_required=0)
        frappe.get_doc.return_value.custom_approval_rules = [rule]
        frappe.get_roles.return_value = ["Inspector"]
        actions.approve_job_card("JC1", "RULE1")
        self.assertNotIn("approval_attachment", frappe.db.set_value.call_args.args[2])

    def test_job_card_submit_requires_every_after_work_approval(self):
        rule = Row(name="R1", approval_point="After Work", instruction_snapshot="Inspect", approval_role="Inspector")
        old = Row(docstatus=0, status="Work In Progress", custom_approval_rules=[rule], time_logs=[], work_order="WO1", operation_id="OP1")
        card = actions.ApprovalJobCard(old)
        card._before = old
        card.docstatus = 1
        with self.assertRaisesRegex(ValueError, "Inspect"):
            card.validate()
        rule.approved_by = "inspector@example.com"
        card.validate()

    def test_submission_accepts_equivalent_serialized_approval_timestamp(self):
        old_rule = Row(name="R1", approval_point="After Work", approved_by="inspector", approved_at=datetime(2026, 11, 27, 10, 0), attachment_required=0)
        old = Row(docstatus=0, status="Work In Progress", custom_approval_rules=[old_rule], time_logs=[Row(name="LOG1", from_time=datetime(2026, 11, 27, 8, 0), to_time=datetime(2026, 11, 27, 9, 0))], work_order="WO1", operation_id="OP1", custom_approval_at=datetime(2026, 11, 27, 9, 0))
        card = actions.ApprovalJobCard(old)
        card._before = old
        card.docstatus = 1
        card.custom_approval_at = "2026-11-27 09:00:00"
        card.time_logs = [Row(name="LOG1", from_time="2026-11-27 08:00:00", to_time="2026-11-27 09:00:00")]
        card.custom_approval_rules = [Row(old_rule, approved_at="2026-11-27 10:00:00", attachment_required="0")]
        card.validate()
        card.custom_approval_rules[0].approved_at = "2026-11-27 10:01:00"
        with self.assertRaisesRegex(ValueError, "cannot be changed directly"):
            card.validate()

    def test_job_card_rejects_forged_approval(self):
        old_rule = Row(name="R1", approval_point="Before Start", approval_role="Manager")
        old = Row(docstatus=0, status="Open", custom_approval_rules=[old_rule], time_logs=[], work_order="WO1", operation_id="OP1")
        card = actions.ApprovalJobCard(old)
        card._before = old
        card.custom_approval_rules = [Row(old_rule, approved_by="forged@example.com")]
        with self.assertRaisesRegex(ValueError, "cannot be changed directly"):
            card.validate()

    def test_job_card_rejects_forged_attachment_or_requirement(self):
        old_rule = Row(name="R1", approval_point="Before Start", approval_role="Manager", attachment_required=1)
        old = Row(docstatus=0, status="Open", custom_approval_rules=[old_rule], time_logs=[], work_order="WO1", operation_id="OP1")
        for update in ({"attachment_required": 0}, {"approval_attachment": "FILE-1"}):
            card = actions.ApprovalJobCard(old)
            card._before = old
            card.custom_approval_rules = [Row(old_rule, **update)]
            with self.subTest(update=update), self.assertRaisesRegex(ValueError, "cannot be changed directly"):
                card.validate()

if __name__ == "__main__": unittest.main()
