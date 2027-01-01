"""Apply optional operation start preferences before ERPNext schedules job cards."""

from datetime import timedelta
import hashlib
import json

import frappe
from erpnext.manufacturing.doctype.work_order.work_order import WorkOrder
from frappe.utils import get_datetime


class PreferredScheduleWorkOrder(WorkOrder):
	def update_work_order_qty_in_so(self):
		# ERPNext v15 WorkOrder.update_work_order_qty_in_so aggregates repeated
		# item codes across the order. ProductionPlan.get_so_items instead reads
		# this value per sales line, in sales UOM, before applying its factor.
		if (not self.production_plan or not self.bom_no or not self.sales_order_item
			or not self.sales_order or self.production_plan_sub_assembly_item or self.product_bundle_item
			or not frappe.db.exists("UI Direct Planning Request", {
				"production_plan": self.production_plan, "bom": self.bom_no, "project": self.project,
			})):
			return super().update_work_order_qty_in_so()

		factor = frappe.db.get_value("Sales Order Item", {
			"name": self.sales_order_item, "parent": self.sales_order, "item_code": self.production_item,
			"stock_uom": self.stock_uom,
		}, "conversion_factor", for_update=True)
		if not factor or factor <= 0:
			frappe.throw("Check the Sales Order line and its stock UOM conversion factor.")
		# Called on submit, close and cancellation after the new status is stored.
		stock_qty = frappe.db.sql("""
			SELECT COALESCE(SUM(qty), 0) FROM `tabWork Order`
			WHERE sales_order = %s AND sales_order_item = %s AND production_item = %s
			  AND docstatus = 1 AND status != 'Closed'
			FOR UPDATE
		""", (self.sales_order, self.sales_order_item, self.production_item))[0][0]
		frappe.db.set_value("Sales Order Item", self.sales_order_item, "work_order_qty",
			float(stock_qty) / float(factor))

	def create_job_card(self):
		# Native on_submit calls this method. Explicit release invokes the same
		# native scheduler after taking a Work Order lock and checking permissions.
		if self.flags.get("allow_job_card_release"):
			return super().create_job_card()
		return None

	def validate(self):
		super().validate()
		previous = self.get_doc_before_save()
		if previous:
			removed = {row.name for row in previous.get("operations") or []} - {row.name for row in self.get("operations") or []}
			if removed:
				frappe.db.sql("""UPDATE `tabFile` SET attached_to_doctype = %s, attached_to_name = %s
					WHERE attached_to_doctype = %s AND attached_to_name IN %s""",
					("Work Order", self.name, "Work Order Operation", tuple(removed)))
		from erpnext_ui.operation_approval_rules import validate_rules
		validate_rules(self)
		validate_plan_review(self)
		for row in self.operations:
			start, end = row.get("custom_preferred_start"), row.get("custom_preferred_end")
			if start and end and get_datetime(end) <= get_datetime(start):
				frappe.throw(f"Row {row.idx}: preferred end must be after preferred start.")

	def set_work_order_operations(self):
		super().set_work_order_operations()
		from frappe.model.naming import set_new_name
		from erpnext_ui.operation_approval_rules import COPY_FIELDS, RULE_FIELDS
		# Native mapping preserves each source BOM and operation order, including
		# repeated operations and multi-level BOMs, but omits custom fields.
		by_bom = {}
		bom_rules = {}
		self.set("custom_approval_rules", [])
		for row in self.operations:
			bom = row.get("bom") or self.bom_no
			if bom not in by_bom:
				by_bom[bom] = iter(frappe.get_all("BOM Operation", filters={"parent": bom}, fields=["name", *RULE_FIELDS], order_by="idx"))
				bom_rules[bom] = frappe.get_doc("BOM", bom).get("custom_approval_rules") or []
			source = next(by_bom[bom], None)
			if source:
				for field in RULE_FIELDS:
					row.set(field, source.get(field))
				if not row.name:
					set_new_name(row)
				for rule in bom_rules[bom]:
					if rule.get("operation_row") == source.name:
						values = {field: rule.get(field) for field in COPY_FIELDS}
						values.update(operation=row.operation, operation_row=row.name)
						self.append("custom_approval_rules", values)

	def set_operation_start_end_time(self, row, idx):
		super().set_operation_start_end_time(row, idx)
		preferred = row.get("custom_preferred_start")
		if preferred and get_datetime(preferred) > get_datetime(row.planned_start_time):
			row.planned_start_time = get_datetime(preferred)
			row.planned_end_time = row.planned_start_time + timedelta(minutes=float(row.time_in_mins))

	def prepare_data_for_job_card(self, row, idx, plan_days, enable_capacity_planning):
		result = super().prepare_data_for_job_card(row, idx, plan_days, enable_capacity_planning)
		preferred_end = row.get("custom_preferred_end")
		if preferred_end and row.planned_end_time and get_datetime(row.planned_end_time) > get_datetime(preferred_end):
			frappe.msgprint(f"Operation {row.operation} is scheduled after its preferred end time.", alert=True)
		return result


def validate_plan_review(order):
	"""Require an explicit, current acknowledgement of differing rule choices."""
	if not frappe.get_meta("Work Order").has_field("custom_operation_plan_reviewed"):
		return
	previous = order.get_doc_before_save()
	if previous and int(previous.docstatus or 0) == 1:
		return
	if (not order.get("sales_order") or not order.get("sales_order_item")) and order.get("custom_operation_schedule_plan"):
		frappe.throw("An operation plan requires its exact Sales Order line.")
	if not order.get("sales_order") or not order.get("sales_order_item"):
		return
	selected = order.get("custom_operation_schedule_plan")
	if selected:
		from erpnext_ui.operation_planning import validate_selected_schedule
		plan = validate_selected_schedule(selected, order.project, order.company, order.sales_order, order.sales_order_item)
		if order.get("production_plan"):
			production_plan = frappe.get_doc("Production Plan", order.production_plan)
			production_plan.check_permission("read")
			source = next((row for row in production_plan.po_items if row.name == order.get("production_plan_item")), None)
			if not source or source.get("custom_operation_schedule_plan") != selected or (source.get("custom_operation_source") or "BOM") != (order.get("custom_operation_source") or "BOM"):
				frappe.throw("The Work Order operation plan must match its Production Plan item.")
	else:
		plans = frappe.get_all("Operation Schedule Plan", filters={"sales_order": order.sales_order,
			"sales_order_item": order.sales_order_item, "docstatus": 1}, fields=["name", "modified"], limit_page_length=2)
		if len(plans) > 1:
			if int(order.docstatus or 0) == 1:
				frappe.throw("Multiple submitted operation plans exist for this Sales Order line. Resolve them before submitting the Work Order.")
			return
		if not plans:
			return
		plan = frappe.get_doc("Operation Schedule Plan", plans[0].name)
	planned = {row.operation_head: sorted(filter(None, (row.get("before_start_template"), row.get("after_work_template"), row.get("approval_template")))) for row in plan.schedule_items}
	comparison = []
	matched_heads = []
	execution = []
	for row in order.get("operations") or []:
		head = row.get("custom_operation_head")
		if not head and row.get("operation") and frappe.get_meta("Operation").has_field("custom_operation_head"):
			head = frappe.db.get_value("Operation", row.operation, "custom_operation_head")
		if head in planned:
			matched_heads.append(head)
		execution.append((row.name, row.get("planned_start_time"), row.get("planned_end_time"), row.get("custom_preferred_start"), row.get("custom_preferred_end"), row.get("workstation")))
		actual = sorted((rule.get("approval_template") or "legacy:" + (rule.get("instruction_snapshot") or rule.get("instruction") or "rule"))
			for rule in order.get("custom_approval_rules") or [] if rule.get("operation_row") == row.name)
		if row.get("custom_approval_stage"):
			actual.append("legacy:" + (row.get("custom_approval_reason") or "rule"))
		comparison.append((row.name, head, planned.get(head), actual))
	missing = sorted(set(planned) - set(matched_heads))
	ambiguous = sorted({head for head in matched_heads if matched_heads.count(head) > 1})
	conflicts = bool(missing or ambiguous) or any(expected is None or sorted(actual) != expected for _, _, expected, actual in comparison)
	if not conflicts:
		order.custom_operation_plan_reviewed = 0
		order.custom_operation_plan_review_hash = None
		return
	signature = hashlib.sha256(json.dumps([plan.name, str(plan.modified), comparison, execution, missing, ambiguous], sort_keys=True, default=str).encode()).hexdigest()
	if order.get("custom_operation_plan_reviewed"):
		if not previous or not previous.get("custom_operation_plan_reviewed"):
			order.custom_operation_plan_review_hash = signature
		elif previous.get("custom_operation_plan_review_hash") == signature:
			order.custom_operation_plan_review_hash = signature
		else:
			order.custom_operation_plan_reviewed = 0
			order.custom_operation_plan_review_hash = None
	if int(order.docstatus or 0) == 1 and not order.get("custom_operation_plan_reviewed"):
		frappe.throw("Review the operation plan differences and confirm the operation plan review before submitting.")


@frappe.whitelist(allow_guest=False, methods=["POST"])
def release_work_order(name):
	"""Create the order's Job Cards once, in the release request transaction."""
	order = frappe.get_doc("Work Order", name)
	order.check_permission("write")
	frappe.has_permission("Job Card", "create", throw=True)
	frappe.db.get_value("Work Order", name, "name", for_update=True)
	order.reload()
	order.check_permission("write")
	if int(order.docstatus or 0) != 1 or order.status in ("Stopped", "Closed", "Completed", "Cancelled"):
		frappe.throw("Release requires an active submitted Work Order.")
	if not order.operations:
		frappe.throw("This Work Order has no operations to release.")
	# Include cancelled and otherwise inaccessible cards so existing cards never
	# cause a second generation; callers do not learn their names.
	if frappe.db.exists("Job Card", {"work_order": order.name}):
		frappe.throw("Job Cards already exist for this Work Order.")
	order.flags.allow_job_card_release = True
	try:
		order.create_job_card()
	finally:
		order.flags.allow_job_card_release = False
	return {"name": order.name}
