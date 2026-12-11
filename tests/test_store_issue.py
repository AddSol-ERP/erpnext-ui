"""Direct issues require source warehouses; other context remains optional."""

import sys
import types
import unittest
from unittest.mock import Mock, patch

if "frappe" not in sys.modules:
	sys.modules["frappe"] = types.ModuleType("frappe")
from erpnext_ui import store_issue


def throw(message):
	raise ValueError(message)


class DirectIssueTests(unittest.TestCase):
	def validate(self, **values):
		doc = {"custom_store_direct_issue": 1, "purpose": "Material Issue", "items": [{}], **values}
		with patch.object(store_issue.frappe, "throw", side_effect=throw, create=True):
			store_issue.validate_direct_issue(doc)

	def test_header_warehouse_with_optional_context_blank(self):
		self.validate(from_warehouse="Stores")

	def test_each_line_can_choose_a_different_warehouse(self):
		self.validate(items=[{"s_warehouse": "Stores A"}, {"s_warehouse": "Stores B"}])

	def test_missing_line_and_header_warehouse_is_rejected(self):
		with self.assertRaisesRegex(ValueError, "every direct issue item"):
			self.validate(items=[{"s_warehouse": "Stores"}, {}])

	def test_direct_issue_cannot_change_to_receipt(self):
		with self.assertRaisesRegex(ValueError, "Material Issue"):
			self.validate(purpose="Material Receipt", from_warehouse="Stores")

	def test_normal_movements_are_unchanged(self):
		self.validate(custom_store_direct_issue=0, purpose="Material Receipt")

	def test_line_work_order_project_defaults_and_conflicts(self):
		class Row(dict):
			def set(self, key, value):
				self[key] = value
		row = Row(custom_store_work_order="WO-1")
		doc = {"company": "Company", "items": [row]}
		info = {
			"Work Order": types.SimpleNamespace(project="P-1", company="Company"),
		}
		meta = types.SimpleNamespace(has_field=lambda field: True)
		db = types.SimpleNamespace(get_value=Mock(side_effect=lambda doctype, *args, **kwargs: info[doctype]))
		with patch.object(store_issue.frappe, "get_meta", return_value=meta, create=True), patch.object(store_issue.frappe, "db", db, create=True), patch.object(store_issue.frappe, "throw", side_effect=throw, create=True):
			store_issue.validate_stock_entry_context(doc)
			self.assertEqual((row["custom_store_work_order"], row["project"]), ("WO-1", "P-1"))
			row["project"] = "P-OTHER"
			with self.assertRaisesRegex(ValueError, "Work Order must match"):
				store_issue.validate_stock_entry_context(doc)
