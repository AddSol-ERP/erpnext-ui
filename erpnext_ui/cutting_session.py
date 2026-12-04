"""Start and stop a plan's job-card logs as one transaction."""

import frappe
from frappe.utils import now_datetime


def _plan(name, permission):
	plan = frappe.get_doc("Cutting Plan", name)
	plan.check_permission(permission)
	return plan


def _lock_plan(name):
	plan = _plan(name, "write")
	frappe.db.get_value("Cutting Plan", name, "name", for_update=True)
	plan.reload()
	plan.check_permission("write")
	return plan


def _check_source(plan):
	if not plan.source_serial_no or not plan.cutting_warehouse:
		frappe.throw("Select and receive a source serial before starting cutting.")
	frappe.db.get_value("Serial No", plan.source_serial_no, "name", for_update=True)
	serial = frappe.get_doc("Serial No", plan.source_serial_no)
	serial.check_permission("read")
	if serial.warehouse != plan.cutting_warehouse:
		frappe.throw("The source serial is no longer in the cutting warehouse.")
	receipts = frappe.get_all("Cutting Source Receipt", filters={"cutting_plan": plan.name, "source_serial_no": plan.source_serial_no, "warehouse": plan.cutting_warehouse}, fields=["material_request"], order_by="creation desc", limit_page_length=0)
	for receipt in receipts:
		if not frappe.has_permission("Material Request", "read", receipt.material_request):
			continue
		request = frappe.get_doc("Material Request", receipt.material_request)
		request.check_permission("read")
		if request.docstatus == 1 and float(request.per_ordered or 0) >= 100 and request.get("custom_cutting_plan") == plan.name and request.get("custom_cutting_serial") == plan.source_serial_no:
			return
	frappe.throw("A fulfilled and acknowledged source request is required before starting cutting.")


def _card(name):
	card = frappe.get_doc("Job Card", name)
	card.check_permission("read")
	card.check_permission("write")
	return card


def _open_logs(card):
	return {row.name for row in card.get("time_logs") or [] if row.from_time and not row.to_time}


@frappe.whitelist(allow_guest=False, methods=["POST"])
def start(plan_name):
	from erpnext_ui.manufacturing import start_job

	plan = _lock_plan(plan_name)
	_check_source(plan)
	plan.validate()
	if frappe.db.exists("Cutting Work Session", {"source_serial_no": plan.source_serial_no, "status": "In Progress"}):
		frappe.throw("This source serial is already in an active cutting session.")
	names = sorted({row.job_card for row in plan.job_cards})
	if not names:
		frappe.throw("Select at least one job card.")
	cards = [_card(name) for name in names]
	for order in sorted({card.work_order for card in cards if card.work_order}):
		frappe.get_doc("Work Order", order).check_permission("read")
		frappe.db.get_value("Work Order", order, "name", for_update=True)
	for card in cards:
		frappe.db.get_value("Job Card", card.name, "name", for_update=True)
		card.reload()
		card.check_permission("write")
		if not card.get("custom_cutting_required") or card.company != plan.company or card.status not in ("Open", "Submitted", "Material Transferred", "On Hold") or int(card.docstatus or 0) == 2:
			frappe.throw(f"Job card {card.name} is no longer eligible to start.")
		if _open_logs(card):
			frappe.throw(f"Job card {card.name} already has an open time log.")
		if frappe.db.sql("""select j.name from `tabCutting Work Session Job` j
			inner join `tabCutting Work Session` s on s.name = j.parent
			where j.job_card = %s and s.status = 'In Progress' limit 1""", (card.name,)):
			frappe.throw(f"Job card {card.name} is already in an active cutting session.")
	now = now_datetime()
	session = frappe.new_doc("Cutting Work Session")
	session.update({"cutting_plan": plan.name, "source_serial_no": plan.source_serial_no,
		"status": "In Progress", "started_by": frappe.session.user, "started_at": now})
	for card in cards:
		before = {row.name for row in card.get("time_logs") or []}
		sub_operation = next((row.sub_operation for row in card.get("sub_operations") or [] if row.status != "Complete"), None)
		employees = [{"employee": row.employee} for row in card.get("employee") or [] if row.employee]
		start_job({"job_card_id": card.name, "start_time": now, "status": "Resume Job" if card.status == "On Hold" else "Work In Progress", "employees": employees, "sub_operation": sub_operation})
		card.reload()
		created = sorted(_open_logs(card) - before)
		if not created:
			frappe.throw(f"Could not identify the time logs started for job card {card.name}.")
		session.append("jobs", {"job_card": card.name, "time_log_names": frappe.as_json(created), "sub_operation": sub_operation})
	session.flags.cutting_session_action = True
	session.insert(ignore_permissions=True)
	return {"name": session.name, "status": session.status}


@frappe.whitelist(allow_guest=False, methods=["POST"])
def stop(plan_name):
	from erpnext.manufacturing.doctype.job_card.job_card import make_time_log

	plan = _lock_plan(plan_name)
	name = frappe.db.get_value("Cutting Work Session", {"cutting_plan": plan.name, "status": "In Progress"}, "name")
	if not name:
		frappe.throw("There is no active cutting session for this plan.")
	frappe.db.get_value("Cutting Work Session", name, "name", for_update=True)
	session = frappe.get_doc("Cutting Work Session", name)
	if session.status != "In Progress":
		frappe.throw("The cutting session has already stopped.")
	cards = []
	for entry in sorted(session.jobs, key=lambda row: row.job_card):
		frappe.db.get_value("Job Card", entry.job_card, "name", for_update=True)
		card = _card(entry.job_card)
		expected = set(frappe.parse_json(entry.time_log_names) or [])
		open_rows = [row for row in card.get("time_logs") or [] if row.from_time and not row.to_time]
		if not expected or card.status != "Work In Progress" or {row.name for row in open_rows} != expected or any((row.operation or "") != (entry.sub_operation or "") for row in open_rows):
			frappe.throw(f"Job card {card.name} has changed since this session started. Review its time logs before stopping.")
		cards.append((card, entry))
	now = now_datetime()
	for card, entry in cards:
		make_time_log({"job_card_id": card.name, "complete_time": now, "status": "On Hold", "completed_qty": 0, "employees": [], "sub_operation": entry.sub_operation})
	session.flags.cutting_session_action = True
	session.status = "Stopped"
	session.ended_by = frappe.session.user
	session.ended_at = now
	session.save(ignore_permissions=True)
	return {"name": session.name, "status": session.status}


@frappe.whitelist(allow_guest=False, methods=["POST"])
def resolve(plan_name):
	"""Close a session only when every log it created is already closed."""
	plan = _lock_plan(plan_name)
	name = frappe.db.get_value("Cutting Work Session", {"cutting_plan": plan.name, "status": "In Progress"}, "name")
	if not name:
		frappe.throw("There is no active cutting session for this plan.")
	frappe.db.get_value("Cutting Work Session", name, "name", for_update=True)
	session = frappe.get_doc("Cutting Work Session", name)
	if session.status != "In Progress":
		frappe.throw("The cutting session has already stopped.")
	for entry in sorted(session.jobs, key=lambda row: row.job_card):
		frappe.db.get_value("Job Card", entry.job_card, "name", for_update=True)
		card = _card(entry.job_card)
		expected = set(frappe.parse_json(entry.time_log_names) or [])
		logs = {row.name: row for row in card.get("time_logs") or []}
		if not expected or any(name not in logs or not logs[name].to_time for name in expected):
			frappe.throw(f"Job card {card.name} still has an open or missing session time log.")
	session.flags.cutting_session_action = True
	session.status = "Stopped"
	session.ended_by = frappe.session.user
	session.ended_at = now_datetime()
	session.save(ignore_permissions=True)
	return {"name": session.name, "status": session.status}


@frappe.whitelist(allow_guest=False)
def current(plan_name):
	plan = _plan(plan_name, "read")
	return frappe.db.get_value("Cutting Work Session", {"cutting_plan": plan.name, "status": "In Progress"}, ["name", "status", "started_by", "started_at"], as_dict=True)
