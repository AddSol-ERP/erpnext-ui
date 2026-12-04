"""Session orchestration and log ownership tests without a running site."""

import importlib.util
import json
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


class Row(dict):
	__getattr__ = dict.get
	__setattr__ = dict.__setitem__
	def check_permission(self, permission):
		if self.get("denied"):
			raise PermissionError(permission)
	def reload(self):
		pass
	def append(self, key, value):
		self.setdefault(key, []).append(Row(value))


frappe = types.ModuleType("frappe")
frappe.whitelist = lambda **kwargs: lambda fn: fn
frappe.throw = lambda message: (_ for _ in ()).throw(ValueError(message))
frappe.db = Mock()
frappe.get_doc = Mock()
frappe.get_all = Mock()
frappe.has_permission = Mock(return_value=True)
frappe.new_doc = Mock()
frappe.as_json = json.dumps
frappe.parse_json = json.loads
frappe.session = Row(user="operator@example.com")
utils = types.ModuleType("frappe.utils")
utils.now_datetime = lambda: "2026-12-04 10:00:00"
manufacturing = types.ModuleType("erpnext_ui.manufacturing")
manufacturing.start_job = Mock()
native = types.ModuleType("erpnext.manufacturing.doctype.job_card.job_card")
native.make_time_log = Mock()
modules = {"frappe": frappe, "frappe.utils": utils, manufacturing.__name__: manufacturing, native.__name__: native}
spec = importlib.util.spec_from_file_location("cutting_session_test", Path(__file__).resolve().parents[1] / "erpnext_ui/cutting_session.py")
module = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, modules):
	spec.loader.exec_module(module)


class CuttingSessionTests(unittest.TestCase):
	def setUp(self):
		frappe.db.reset_mock(side_effect=True, return_value=True)
		frappe.db.exists.return_value = False
		frappe.db.sql.return_value = []
		manufacturing.start_job.reset_mock(side_effect=True)
		native.make_time_log.reset_mock()
		self.plan = Row(name="P1", company="C1", source_serial_no="SER1", cutting_warehouse="CUT", job_cards=[Row(job_card="JC1")], validate=Mock())
		self.card = Row(name="JC1", work_order="WO1", company="C1", status="Open", docstatus=0, custom_cutting_required=1, time_logs=[], employee=[], sub_operations=[])
		self.session = Row(name="SESSION1", flags=Row(), insert=Mock(), save=Mock(), jobs=[])
		self.order = Row()
		frappe.get_doc.side_effect = lambda doctype, name: {"Cutting Plan": self.plan, "Job Card": self.card, "Work Order": self.order, "Cutting Work Session": self.session}[doctype]
		frappe.new_doc.return_value = self.session
		self.patcher = patch.dict(sys.modules, modules)
		self.patcher.start()
		self.addCleanup(self.patcher.stop)

	def test_start_records_only_the_new_time_log(self):
		def start(args):
			self.card.time_logs.append(Row(name="LOG1", from_time="now", to_time=None, operation=None))
		manufacturing.start_job.side_effect = start
		with patch.object(module, "_check_source"):
			result = module.start("P1")
		self.assertEqual(result["status"], "In Progress")
		self.assertEqual(json.loads(self.session.jobs[0].time_log_names), ["LOG1"])
		self.session.insert.assert_called_once_with(ignore_permissions=True)

	def test_open_log_prevents_start_without_mutation(self):
		self.card.time_logs = [Row(name="FOREIGN", from_time="now", to_time=None)]
		with patch.object(module, "_check_source"), self.assertRaisesRegex(ValueError, "open time log"):
			module.start("P1")
		manufacturing.start_job.assert_not_called()
		self.session.insert.assert_not_called()

	def test_source_receipt_is_revalidated_against_current_warehouse(self):
		serial = Row(name="SER1", warehouse="STORE")
		frappe.get_doc.side_effect = lambda doctype, name: serial
		with self.assertRaisesRegex(ValueError, "no longer"):
			module._check_source(self.plan)
		serial.warehouse = "CUT"
		frappe.get_all.return_value = []
		with self.assertRaisesRegex(ValueError, "acknowledged"):
			module._check_source(self.plan)

	def test_stop_refuses_to_close_another_session_log(self):
		self.session.status = "In Progress"
		self.session.jobs = [Row(job_card="JC1", time_log_names='["LOG1"]', sub_operation=None)]
		self.card.status = "Work In Progress"
		self.card.time_logs = [Row(name="LOG1", from_time="now", to_time=None), Row(name="OTHER", from_time="now", to_time=None)]
		frappe.db.get_value.side_effect = lambda dt, *args, **kwargs: "SESSION1" if dt == "Cutting Work Session" else None
		with self.assertRaisesRegex(ValueError, "time logs"):
			module.stop("P1")
		native.make_time_log.assert_not_called()

	def test_stop_only_pauses_matching_session_logs(self):
		self.session.status = "In Progress"
		self.session.jobs = [Row(job_card="JC1", time_log_names='["LOG1"]', sub_operation=None)]
		self.card.status = "Work In Progress"
		self.card.time_logs = [Row(name="LOG1", from_time="now", to_time=None, operation=None)]
		frappe.db.get_value.side_effect = lambda dt, *args, **kwargs: "SESSION1" if dt == "Cutting Work Session" else None
		self.assertEqual(module.stop("P1")["status"], "Stopped")
		self.assertEqual(native.make_time_log.call_args.args[0]["status"], "On Hold")
		self.assertEqual(native.make_time_log.call_args.args[0]["completed_qty"], 0)

	def test_resolve_requires_owned_logs_already_closed(self):
		self.session.status = "In Progress"
		self.session.jobs = [Row(job_card="JC1", time_log_names='["LOG1"]', sub_operation=None)]
		self.card.time_logs = [Row(name="LOG1", from_time="now", to_time=None)]
		frappe.db.get_value.side_effect = lambda dt, *args, **kwargs: "SESSION1" if dt == "Cutting Work Session" else None
		with self.assertRaisesRegex(ValueError, "open or missing"):
			module.resolve("P1")
		self.card.time_logs[0].to_time = "later"
		self.assertEqual(module.resolve("P1")["status"], "Stopped")
		native.make_time_log.assert_not_called()


if __name__ == "__main__":
	unittest.main()
