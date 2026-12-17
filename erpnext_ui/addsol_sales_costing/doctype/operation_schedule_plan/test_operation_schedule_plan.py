"""Tests for plan-level and operation-level resource assignment rules."""

from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from erpnext_ui.addsol_sales_costing.doctype.operation_schedule_plan.operation_schedule_plan import (
	OperationSchedulePlan,
)
from erpnext_ui.addsol_sales_costing.doctype.resource_type.resource_type import ResourceType


class TestOperationScheduleSalesLine(FrappeTestCase):
	def test_sales_line_must_belong_to_selected_order(self):
		plan = frappe.new_doc("Operation Schedule Plan")
		plan.sales_order = "SO-1"
		plan.sales_order_item = "LINE-1"
		with patch(
			"erpnext_ui.addsol_sales_costing.doctype.operation_schedule_plan.operation_schedule_plan.frappe.db.get_value",
			return_value=frappe._dict(parent="SO-1", parenttype="Sales Order", parentfield="items"),
		):
			plan._validate_sales_order_item()
		with patch(
			"erpnext_ui.addsol_sales_costing.doctype.operation_schedule_plan.operation_schedule_plan.frappe.db.get_value",
			return_value=frappe._dict(parent="SO-2", parenttype="Sales Order", parentfield="items"),
		):
			with self.assertRaises(frappe.ValidationError):
				plan._validate_sales_order_item()

	def test_plan_without_line_requires_production_item(self):
		plan = frappe.new_doc("Operation Schedule Plan")
		with self.assertRaises(frappe.ValidationError):
			plan._validate_sales_order_item()


class TestOperationSchedulePlanResourceScopes(FrappeTestCase):
	def test_plan_level_child_is_direct_and_has_no_operation_head(self):
		parent_field = frappe.get_meta("Operation Schedule Plan").get_field("plan_resource_assignments")
		child_meta = frappe.get_meta("Plan-Level Resource Assignment")

		self.assertEqual(parent_field.fieldtype, "Table")
		self.assertEqual(parent_field.options, "Plan-Level Resource Assignment")
		self.assertTrue(child_meta.istable)
		self.assertIsNone(child_meta.get_field("operation_head"))

	def test_legacy_resource_type_defaults_to_operation_level(self):
		doc = frappe.get_doc(
			{
				"doctype": "Resource Type",
				"resource_type_name": "Test Legacy Scope",
				"resource_source": "Employee",
			}
		)

		doc.validate()

		self.assertEqual(doc.assignment_scope, "Operation-Level")

	def test_resource_type_rejects_unknown_scope(self):
		doc = frappe.get_doc(
			{
				"doctype": "Resource Type",
				"resource_type_name": "Test Invalid Scope",
				"resource_source": "Employee",
				"assignment_scope": "Project-Level",
			}
		)

		with self.assertRaises(frappe.ValidationError):
			doc.validate()

	def test_plan_level_scope_is_accepted_only_in_plan_table(self):
		plan = self._make_plan(
			"plan_resource_assignments",
			self._assignment_row(employee="EMP-PLAN"),
		)

		self._validate_rows(plan, "plan_resource_assignments", "Plan-Level", "Plan-Level")
		operation_plan = self._make_plan(
			"resource_assignments",
			self._assignment_row(operation_head="Fabrication", employee="EMP-OP"),
		)
		operation_plan.schedule_items = [frappe._dict(operation_head="Fabrication")]
		with self.assertRaises(frappe.ValidationError):
			self._validate_rows(operation_plan, "resource_assignments", "Operation-Level", "Plan-Level")

	def test_both_scope_and_legacy_blank_scope_preserve_operation_assignments(self):
		for scope in ("Both", ""):
			plan = self._make_plan(
				"resource_assignments",
				self._assignment_row(operation_head="Fabrication", employee=f"EMP-{scope or 'LEGACY'}"),
			)
			plan.schedule_items = [frappe._dict(operation_head="Fabrication")]
			self._validate_rows(plan, "resource_assignments", "Operation-Level", scope)

	def test_plan_level_multiple_resources_follow_resource_type_setting(self):
		plan = self._make_plan(
			"plan_resource_assignments",
			self._assignment_row(employee="EMP-1", idx=1),
			self._assignment_row(employee="EMP-2", idx=2),
		)

		with self.assertRaises(frappe.ValidationError):
			self._validate_rows(plan, "plan_resource_assignments", "Plan-Level", "Plan-Level")

		self._validate_rows(
			plan,
			"plan_resource_assignments",
			"Plan-Level",
			"Plan-Level",
			allow_multiple_resources=True,
		)

	def test_each_supported_resource_source_validates_at_plan_level(self):
		resource_fields = {
			"Employee": ("employee", "EMP-PLAN", 0),
			"Workstation": ("workstation", "WS-PLAN", 0),
			"Outsourced Team": ("outsourced_team", "OT-PLAN", 1),
		}
		for source, (fieldname, resource, capacity) in resource_fields.items():
			with self.subTest(source=source):
				plan = self._make_plan(
					"plan_resource_assignments",
					self._assignment_row(**{fieldname: resource, "planned_capacity": capacity}),
				)
				self._validate_rows(
					plan,
					"plan_resource_assignments",
					"Plan-Level",
					"Plan-Level",
					resource_source=source,
				)

	def _make_plan(self, table_field, *rows):
		plan = frappe.new_doc("Operation Schedule Plan")
		plan.set(table_field, list(rows))
		return plan

	@staticmethod
	def _assignment_row(**values):
		return frappe._dict(
			{
				"idx": 1,
				"resource_type": "Test Resource Type",
				"resource_source": "Employee",
				"employee": None,
				"workstation": None,
				"outsourced_team": None,
				"planned_capacity": 0,
				"capacity_unit": "Hours",
				**values,
			}
		)

	def _validate_rows(
		self,
		plan,
		table_field,
		assignment_scope,
		type_scope,
		allow_multiple_resources=False,
		resource_source="Employee",
	):
		resource_type = frappe._dict(
			{
				"resource_source": resource_source,
				"assignment_scope": type_scope,
				"is_active": 1,
				"allow_multiple_resources": allow_multiple_resources,
				"default_capacity_unit": "Hours",
			}
		)
		with (
			patch(
				"erpnext_ui.addsol_sales_costing.doctype.operation_schedule_plan.operation_schedule_plan.frappe.get_doc",
				return_value=resource_type,
			),
			patch.object(OperationSchedulePlan, "_validate_resource_is_active"),
			patch.object(plan, "get_doc_before_save", return_value=None),
		):
			plan._validate_assignment_rows(table_field, assignment_scope)
