"""Optional operation approval snapshots and server-side job card enforcement."""

import frappe
from erpnext.manufacturing.doctype.job_card.job_card import JobCard
from frappe.utils import get_datetime, now_datetime

from erpnext_ui.operation_approval_rules import AUDIT_FIELDS, RULE_FIELDS, assert_allowed, work_recorded


def approval_value(field, value):
	"""Compare persisted and JSON-round-tripped values without weakening checks."""
	if value is None or value == "":
		return 0 if field == "attachment_required" else None
	if field in ("approved_at", "custom_approval_at", "from_time", "to_time"):
		return get_datetime(value)
	if field == "attachment_required":
		return int(value)
	return value


class ApprovalJobCard(JobCard):
	def before_insert(self):
		# Capture the operation's current setting; changes to the master do not
		# silently reclassify existing work in progress.
		if frappe.get_meta("Job Card").has_field("custom_cutting_required") and frappe.get_meta("Operation").has_field("custom_cutting_required"):
			self.set("custom_cutting_required", int(bool(self.operation and frappe.db.get_value("Operation", self.operation, "custom_cutting_required"))))
		# Never accept approval state or configuration supplied by the client.
		self.set("custom_approval_rules", [])
		for field in (*RULE_FIELDS, *AUDIT_FIELDS):
			self.set(field, None)
		if self.work_order and self.operation_id:
			work_order = frappe.get_doc("Work Order", self.work_order)
			for rule in work_order.get("custom_approval_rules") or []:
				if rule.get("operation_row") == self.operation_id:
					self.append("custom_approval_rules", {key: rule.get(key) for key in (
						"operation", "operation_row", "approval_template", "approval_point", "perspective", "instruction",
						"instruction_snapshot", "approval_role", "note", "attachment_required")})
			row = frappe.db.get_value("Work Order Operation", {"name": self.operation_id, "parent": self.work_order}, list(RULE_FIELDS), as_dict=True)
			if row:
				for field in RULE_FIELDS:
					self.set(field, row.get(field))

	def validate(self):
		old = self.get_doc_before_save()
		if not old and self.get("time_logs"):
			assert_allowed(self, "start")
			if any(float(row.get("completed_qty") or 0) > 0 for row in self.time_logs):
				assert_allowed(self, "complete")
		if not old and int(self.docstatus or 0) == 1:
			assert_allowed(self, "release")
		if old:
			if self.get("custom_cutting_required") != old.get("custom_cutting_required") and not getattr(self.flags, "allow_cutting_change", False):
				frappe.throw("Change cutting eligibility through the job card action.")
			if any(row.get("approval_point") == "After Work" and row.get("approved_by") for row in old.get("custom_approval_rules") or []):
				log_fields = ("name", "from_time", "to_time", "completed_qty", "operation", "employee")
				if [tuple(approval_value(field, row.get(field)) for field in log_fields) for row in self.get("time_logs") or []] != [tuple(approval_value(field, row.get(field)) for field in log_fields) for row in old.get("time_logs") or []] or self.get("process_loss_qty") != old.get("process_loss_qty"):
					frappe.throw("Work records cannot be changed after an after-work approval.")
			fields = ("name", "operation", "operation_row", "approval_template", "approval_point", "perspective", "instruction", "instruction_snapshot", "approval_role", "note", "attachment_required", "approval_attachment", "approved_by", "approved_at")
			if [tuple(approval_value(field, row.get(field)) for field in fields) for row in self.get("custom_approval_rules") or []] != [tuple(approval_value(field, row.get(field)) for field in fields) for row in old.get("custom_approval_rules") or []]:
				frappe.throw("Job card approval rules cannot be changed directly.")
			for field in (*RULE_FIELDS, *AUDIT_FIELDS, "work_order", "operation_id"):
				if approval_value(field, self.get(field)) != approval_value(field, old.get(field)):
					frappe.throw("Job card approval and operation identity cannot be changed directly.")
			if not old.get(AUDIT_FIELDS[0]) or old.get("custom_approval_rules"):
				if self.status == "Work In Progress" and self.status != old.status:
					assert_allowed(old, "start")
				if old.get(RULE_FIELDS[0]) == "Before Start" and [r.as_dict() for r in self.get("time_logs") or []] != [r.as_dict() for r in old.get("time_logs") or []]:
					assert_allowed(old, "start")
				if self.status in ("Complete", "Completed") and self.status != old.status:
					assert_allowed(old, "complete")
				old_logs = {row.name: row for row in old.get("time_logs") or []}
				for row in self.get("time_logs") or []:
					previous = old_logs.get(row.name)
					if not previous and row.get("from_time"):
						assert_allowed(old, "start")
					old_qty = float(previous.get("completed_qty") or 0) if previous else 0
					if float(row.get("completed_qty") or 0) > old_qty:
						assert_allowed(old, "complete")
				if int(self.docstatus or 0) == 1 and int(old.docstatus or 0) == 0:
					assert_allowed(old, "complete")
					assert_allowed(old, "release")
		super().validate()


def set_cutting_eligibility(name, enabled):
	"""Allow managers with Job Card write permission to classify active cards."""
	if not (frappe.session.user == "Administrator" or set(frappe.get_roles()) & {"Manufacturing Manager", "System Manager"}):
		frappe.throw("Only a manufacturing manager can change cutting eligibility.", frappe.PermissionError)
	if not frappe.get_meta("Job Card").has_field("custom_cutting_required"):
		frappe.throw("Cutting settings are unavailable. Migrate the ERP UI app.")
	if str(enabled) not in ("0", "1"):
		frappe.throw("Choose a valid cutting eligibility value.")
	card = frappe.get_doc("Job Card", name)
	card.check_permission("write")
	frappe.db.get_value("Job Card", name, "name", for_update=True)
	card.reload()
	card.check_permission("write")
	if int(card.docstatus or 0) == 2 or card.status in ("Completed", "Cancelled"):
		frappe.throw("Cutting eligibility cannot be changed on a completed or cancelled job card.")
	card.flags.allow_cutting_change = True
	card.custom_cutting_required = int(enabled)
	card.save()
	return {"cutting_required": card.custom_cutting_required}


def record_approval(card, rule, values, remark):
	"""Insert an audit event in the same transaction as the rule update."""
	frappe.get_doc({
		"doctype": "UI Operation Approval Event",
		"job_card": card.name,
		"work_order": card.get("work_order"),
		"operation": card.get("operation"),
		"rule_reference": rule.get("name"),
		"approval_point": rule.get("approval_point"),
		"perspective": rule.get("perspective"),
		"instruction": rule.get("instruction_snapshot") or rule.get("instruction"),
		"approval_role": rule.get("approval_role"),
		"approved_by": values["approved_by"],
		"approved_at": values["approved_at"],
		"attachment": values.get("approval_attachment"),
		"remark": remark,
	}).insert(ignore_permissions=True)


def approval_history(name):
	card = frappe.get_doc("Job Card", name)
	card.check_permission("read")
	return frappe.get_all("UI Operation Approval Event", filters={"job_card": card.name},
		fields=["name", "rule_reference", "approval_point", "perspective", "instruction", "approval_role", "approved_by", "approved_at", "attachment", "remark"],
		order_by="approved_at asc, creation asc", limit_page_length=0)


def pending_approval_queue(scope="mine", project=None):
	"""Return pending rules only for Job Cards the current user may read."""
	user = frappe.session.user
	roles = set(frappe.get_roles(user))
	if scope not in ("mine", "all"):
		frappe.throw("Invalid approval queue scope.")
	if scope == "all" and user != "Administrator" and not roles.intersection({"Manufacturing Manager", "System Manager"}):
		frappe.throw("Only production managers can view all pending approvals.", frappe.PermissionError)
	if project:
		frappe.get_doc("Project", project).check_permission("read")
	result = []
	filters = {"docstatus": ["!=", 2], "status": ["not in", ["Completed", "Cancelled"]]}
	if project:
		filters["project"] = project
	for item in frappe.get_list("Job Card", filters=filters, fields=["name"], limit_page_length=0):
		card = frappe.get_doc("Job Card", item.name)
		if not card.has_permission("read"):
			continue
		if project and card.get("project") != project:
			continue
		finished = work_recorded(card)
		rules = list(card.get("custom_approval_rules") or [])
		if card.get("custom_approval_stage") and not card.get("custom_approval_by"):
			rules.append({"name": "legacy", "approval_point": card.get("custom_approval_stage"), "approval_role": card.get("custom_approval_role"), "instruction_snapshot": card.get("custom_approval_reason")})
		for rule in rules:
			role = rule.get("approval_role")
			if rule.get("approved_by") or not role or (scope == "mine" and role not in roles):
				continue
			result.append({"job_card": card.name, "work_order": card.get("work_order"), "project": card.get("project"), "operation": card.get("operation"), "status": card.get("status"), "rule_name": rule.get("name"), "approval_point": rule.get("approval_point"), "perspective": rule.get("perspective"), "instruction": rule.get("instruction_snapshot") or rule.get("instruction"), "approval_role": role, "attachment_required": rule.get("attachment_required") or 0, "ready": rule.get("approval_point") != "After Work" or finished, "can_approve": role in roles})
	return result


def approve_job_card(name, rule_name=None, upload=None, remark=None, evidence_url=None):
	card = frappe.get_doc("Job Card", name)
	card.check_permission("read")
	if remark is not None and (not isinstance(remark, str) or len(remark) > 1000):
		frappe.throw("Approval note must be at most 1000 characters.")
	remark = (remark or "").strip()
	frappe.db.get_value("Job Card", name, "name", for_update=True)
	card.reload()
	if card.docstatus == 2 or card.status in ("Completed", "Cancelled"):
		frappe.throw("This job card is already finished or cancelled.")
	if rule_name:
		rule = next((row for row in card.get("custom_approval_rules") or [] if row.name == rule_name), None)
		if not rule:
			frappe.throw("Approval rule not found on this job card.")
		if rule.get("approved_by"):
			frappe.throw("This approval rule has already been approved.")
		if rule.get("approval_role") not in frappe.get_roles(frappe.session.user):
			frappe.throw("You do not have the role required to approve this operation.", frappe.PermissionError)
		if rule.get("approval_point") == "After Work":
			if not work_recorded(card):
				frappe.throw("Record and finish the work before approving this rule.")
		if upload and evidence_url:
			frappe.throw("Select one attachment or link for this approval.")
		if int(rule.get("attachment_required") or 0) and not upload and not evidence_url:
			frappe.throw("Attach a file before approving this rule.")
		values = {"approved_by": frappe.session.user, "approved_at": now_datetime()}
		if upload:
			filename = (upload.filename or "").strip()
			content = upload.stream.read()
			if not filename or not content:
				frappe.throw("Select a non-empty attachment before approving this rule.")
			from frappe.utils.file_manager import save_file
			file_doc = save_file(filename, content, "Job Card", card.name, is_private=1)
			values["approval_attachment"] = file_doc.name
		elif evidence_url:
			from urllib.parse import urlsplit

			if not isinstance(evidence_url, str):
				frappe.throw("Enter a valid HTTP or HTTPS link.")
			url = evidence_url.strip()
			try:
				parsed = urlsplit(url)
				valid = parsed.scheme.lower() in ("http", "https") and parsed.hostname and not parsed.username and not parsed.password and not any(c.isspace() or ord(c) < 32 for c in url)
			except ValueError:
				valid = False
			if not valid or len(url) > 2048:
				frappe.throw("Enter a valid HTTP or HTTPS link.")
			file_doc = frappe.get_doc({"doctype": "File", "file_name": parsed.hostname[:140], "file_url": url,
				"attached_to_doctype": "Job Card", "attached_to_name": card.name, "is_private": 1})
			file_doc.insert(ignore_permissions=True)
			values["approval_attachment"] = file_doc.name
		frappe.db.set_value("UI Operation Approval Rule", rule.name, values)
		record_approval(card, rule, values, remark)
		return {"approved_by": frappe.session.user}
	if not card.get(RULE_FIELDS[0]):
		frappe.throw("This operation has no approval requirement.")
	if card.get(AUDIT_FIELDS[0]):
		frappe.throw("This operation has already been approved.")
	if card.get(RULE_FIELDS[1]) not in frappe.get_roles(frappe.session.user):
		frappe.throw("You do not have the role required to approve this operation.", frappe.PermissionError)
	values = {AUDIT_FIELDS[0]: frappe.session.user, AUDIT_FIELDS[1]: now_datetime()}
	frappe.db.set_value("Job Card", name, values)
	record_approval(card, {"name": "legacy", "approval_point": card.get(RULE_FIELDS[0]), "approval_role": card.get(RULE_FIELDS[1]), "instruction_snapshot": card.get(RULE_FIELDS[2])},
		{"approved_by": values[AUDIT_FIELDS[0]], "approved_at": values[AUDIT_FIELDS[1]]}, remark)
	return {"approved_by": frappe.session.user}


def release_job_card(name):
	card = frappe.get_doc("Job Card", name)
	card.check_permission("submit")
	frappe.db.get_value("Job Card", name, "name", for_update=True)
	card.reload()
	assert_allowed(card, "complete")
	assert_allowed(card, "release")
	card.submit()
	return {"name": card.name}
