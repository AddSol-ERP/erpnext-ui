# Copyright (c) 2026, Addition Solutions and contributors

import frappe
from frappe import _
from frappe.model.document import Document


class OperationSchedulePlan(Document):
	def before_validate(self):
		if self.is_new() and not self.sales_order:
			frappe.throw(_("Select a Sales Order before creating an Operation Schedule Plan."))
		if self.is_new() and not self.sales_order_item:
			frappe.throw(_("Select a Sales Order item before creating an Operation Schedule Plan."))
		self._validate_sales_order_item()
		if self.sales_order:
			order = frappe.db.get_value("Sales Order", self.sales_order, ["project", "customer", "company"], as_dict=True)
			if not order:
				frappe.throw(_("Sales Order {0} does not exist.").format(self.sales_order))
			if self.project and order.project != self.project:
				frappe.throw(_("Sales Order {0} must belong to Project {1}.").format(self.sales_order, self.project))
			if self.company and order.company != self.company:
				frappe.throw(_("Sales Order {0} must belong to Company {1}.").format(self.sales_order, self.company))
			self.customer = order.customer
		work_order_project = None
		work_order_company = None
		if self.work_order:
			if not frappe.db.exists("Work Order", self.work_order):
				frappe.throw(_("Work Order {0} does not exist.").format(self.work_order))
			work_order_project, work_order_company = frappe.db.get_value(
				"Work Order", self.work_order, ["project", "company"]
			)
			if not self.project and work_order_project:
				self.project = work_order_project
			if not self.company and work_order_company:
				self.company = work_order_company
			if self.project and work_order_project and self.project != work_order_project:
				frappe.throw(
					_("Work Order {0} belongs to Project {1}.").format(self.work_order, work_order_project)
				)
			if self.company and work_order_company and self.company != work_order_company:
				frappe.throw(_("Work Order {0} belongs to Company {1}.").format(self.work_order, work_order_company))
		if not self.project and self.predesign_cost:
			self.project = frappe.db.get_value("PreDesign Cost", self.predesign_cost, "project")
		if not self.project and self.quotation and frappe.get_meta("Quotation").has_field("custom_project"):
			self.project = frappe.db.get_value("Quotation", self.quotation, "custom_project")
		if self.work_order and self.project and not work_order_project:
			# Older plans could link a Work Order that had no Project. Allow
			# edits to those plans while enforcing the link on new assignments.
			previous = self.get_doc_before_save()
			if not previous or (previous.project, previous.work_order) != (self.project, self.work_order):
				frappe.throw(_("Work Order {0} is not linked to this Project.").format(self.work_order))
		if not self.company and self.project:
			self.company = frappe.db.get_value("Project", self.project, "company")
		if not self.company:
			self.company = frappe.defaults.get_user_default("Company") or frappe.defaults.get_defaults().get("company")
		if self.project and self.company:
			project_company = frappe.db.get_value("Project", self.project, "company")
			if project_company and project_company != self.company:
				frappe.throw(_("Project {0} belongs to Company {1}.").format(self.project, project_company))

	def _validate_sales_order_item(self):
		"""Keep the row identity exact; legacy plans may not have a row yet."""
		if not self.sales_order_item:
			return
		if not self.sales_order:
			frappe.throw(_("Select a Sales Order for the Sales Order item."))
		row = frappe.db.get_value(
			"Sales Order Item", self.sales_order_item, ["parent", "parenttype", "parentfield"], as_dict=True
		)
		if not row or row.parent != self.sales_order or row.parenttype != "Sales Order" or row.parentfield != "items":
			frappe.throw(_("The selected Sales Order item must belong to Sales Order {0}.").format(self.sales_order))

	def validate(self):
		seen_heads = set()
		previous = self.get_doc_before_save()
		previous_items = {row.name: row for row in (previous.get("schedule_items") or [])} if previous else {}
		for row in self.get("schedule_items") or []:
			old = previous_items.get(row.name)
			if row.get("approval_template") and (not old or old.get("approval_template") != row.approval_template):
				template = frappe.get_doc("UI Operation Approval Template", row.approval_template)
				template.check_permission("read")
				if not template.enabled:
					frappe.throw(_("Row #{0}: select an enabled approval rule.").format(row.idx))
			if not row.operation_head:
				frappe.throw(_("Row #{0}: select an Operation Head.").format(row.idx))
			if not row.start_date or not row.end_date:
				if self.flags.get("allow_legacy_blank_dates"):
					continue
				frappe.throw(_("Row #{0}: Start Date and End Date are required.").format(row.idx))
			if row.end_date < row.start_date:
				frappe.throw(_("Row #{0}: End Date cannot be before Start Date.").format(row.idx))
			if row.operation_head in seen_heads:
				frappe.throw(_("Operation Head {0} can appear only once per plan.").format(row.operation_head))
			seen_heads.add(row.operation_head)
		self._validate_resource_assignments()

	def _validate_resource_assignments(self):
		self._validate_assignment_rows("resource_assignments", "Operation-Level")
		self._validate_assignment_rows("plan_resource_assignments", "Plan-Level")

	def _validate_assignment_rows(self, table_field, assignment_scope):
		previous = self.get_doc_before_save()
		previous_rows = {row.name: row for row in (previous.get(table_field) or [])} if previous else {}
		seen = set()
		seen_by_type = set()
		for row in self.get(table_field) or []:
			if assignment_scope == "Operation-Level" and not row.operation_head:
				frappe.throw(
					_("Operation-level resource assignment row #{0}: Operation Head is required.").format(row.idx)
				)
			if not row.resource_type:
				frappe.throw(
					_("{0} resource assignment row #{1}: Resource Type is required.").format(assignment_scope, row.idx)
				)
			if assignment_scope == "Operation-Level" and not any(
				item.operation_head == row.operation_head for item in self.get("schedule_items") or []
			):
				frappe.throw(
					_("Resource assignment row #{0}: add Operation Head {1} to the schedule first.").format(
						row.idx, row.operation_head
					)
				)

			type_doc = frappe.get_doc("Resource Type", row.resource_type)
			type_scope = type_doc.assignment_scope or "Operation-Level"
			prior = previous_rows.get(row.name)
			comparison_fields = ["resource_type", "employee", "workstation", "outsourced_team"]
			if assignment_scope == "Operation-Level":
				comparison_fields.append("operation_head")
			unchanged = prior and all(prior.get(key) == row.get(key) for key in comparison_fields)
			allowed_scopes = {
				"Operation-Level": ("Operation-Level", "Both"),
				"Plan-Level": ("Plan-Level", "Both"),
			}
			if type_scope not in allowed_scopes[assignment_scope] and not unchanged:
				frappe.throw(
					_("Resource Type {0} is not configured for {1} assignments.").format(
						row.resource_type, assignment_scope
					)
				)
			resource_fields = {
				"Employee": "employee",
				"Workstation": "workstation",
				"Outsourced Team": "outsourced_team",
			}
			fieldname = resource_fields.get(type_doc.resource_source)
			if not fieldname:
				frappe.throw(_("Resource Type {0} has an unsupported Resource Source.").format(row.resource_type))
			resource_values = {key: row.get(key) for key in resource_fields.values() if row.get(key)}
			if set(resource_values) != {fieldname}:
				frappe.throw(
					_("Resource assignment row #{0}: select exactly one {1} resource.").format(
						row.idx, type_doc.resource_source
					)
				)
			resource_name = row.get(fieldname)
			row.resource_source = type_doc.resource_source

			if not type_doc.is_active and not unchanged:
				frappe.throw(_("Resource Type {0} is inactive and cannot be assigned.").format(row.resource_type))
			self._validate_resource_is_active(type_doc.resource_source, resource_name, unchanged)

			key = (
				(row.operation_head if assignment_scope == "Operation-Level" else None),
				row.resource_type,
				resource_name,
			)
			if key in seen:
				if assignment_scope == "Operation-Level":
					frappe.throw(
						_("Resource {0} is assigned more than once to Operation Head {1}.").format(
							resource_name, row.operation_head
						)
					)
				frappe.throw(
					_("Resource {0} is assigned more than once at the plan level.").format(resource_name)
				)
			seen.add(key)
			type_key = (
				(row.operation_head if assignment_scope == "Operation-Level" else None),
				row.resource_type,
			)
			if not type_doc.allow_multiple_resources and type_key in seen_by_type:
				if assignment_scope == "Operation-Level":
					frappe.throw(
						_("Resource Type {0} allows only one resource for Operation Head {1}.").format(
							row.resource_type, row.operation_head
						)
					)
				frappe.throw(
					_("Resource Type {0} allows only one resource per plan.").format(row.resource_type)
				)
			seen_by_type.add(type_key)
			if not row.capacity_unit:
				row.capacity_unit = row.get("capacity_unit") or type_doc.default_capacity_unit
			if type_doc.resource_source == "Outsourced Team" and not row.planned_capacity:
				row.planned_capacity = frappe.db.get_value("Outsourced Team", row.outsourced_team, "default_capacity") or 0
				if not row.capacity_unit:
					row.capacity_unit = frappe.db.get_value("Outsourced Team", row.outsourced_team, "capacity_unit")

	@staticmethod
	def _validate_resource_is_active(source, name, unchanged):
		if source == "Employee":
			status = frappe.db.get_value("Employee", name, "status")
			active = status == "Active"
		elif source == "Workstation":
			# ERPNext v15 Workstation has no disabled flag; operational status is
			# not a planning eligibility setting.
			active = frappe.db.exists("Workstation", name)
		else:
			team = frappe.db.get_value("Outsourced Team", name, ["is_active", "supplier"], as_dict=True)
			active = bool(team and team.is_active)
			if active and frappe.db.exists("DocType", "Supplier") and frappe.get_meta("Supplier").has_field("disabled"):
				active = not frappe.db.get_value("Supplier", team.supplier, "disabled")
		if not active and not unchanged:
			frappe.throw(_("Selected {0} resource {1} is inactive or unavailable.").format(source, name))
