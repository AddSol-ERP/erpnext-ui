"""Permission-checked Project health summaries and Administrator thresholds."""

import frappe
from frappe import _
from frappe.utils import cint, flt, getdate, nowdate

from erpnext_ui.planning_api.operation_queries import get_summary_rows as get_schedule_summary
from erpnext_ui.planning_api.predesign_queries import (
	REPORT_ROLES,
	default_cost_head,
	get_actual_rows,
	get_committed_rows,
	get_predesign_rows,
)

SETTINGS_DOCTYPE = "Project Health Settings"
MAX_PROJECTS = 20
DEFAULTS = {
	"cost_warning_percent": 5,
	"cost_critical_percent": 10,
	"schedule_warning_days": 1,
	"schedule_critical_days": 8,
	"quality_pending_warning_count": 1,
	"quality_rejected_critical_count": 1,
}
SETTINGS_FIELDS = set(DEFAULTS)


def _require_settings_access():
	if frappe.session.user == "Administrator" or frappe.has_role("System Manager"):
		return
	frappe.throw(
		_("Only an Administrator or System Manager can change Project health thresholds."),
		frappe.PermissionError,
	)


def _settings():
	if not frappe.db.exists("DocType", SETTINGS_DOCTYPE):
		return dict(DEFAULTS)
	settings = frappe.get_single(SETTINGS_DOCTYPE)
	return {
		field: settings.get(field) if settings.get(field) is not None else default
		for field, default in DEFAULTS.items()
	}


def _traffic_light(value, warning, critical):
	if value >= critical:
		return "red"
	if value >= warning:
		return "orange"
	return "green"


@frappe.whitelist(allow_guest=False)
def get_project_health_settings():
	"""Read Project health thresholds; the settings screen is admin-only."""
	_require_settings_access()
	return _settings()


@frappe.whitelist(allow_guest=False)
def save_project_health_settings(payload=None):
	"""Save only the explicit Project health threshold allowlist."""
	_require_settings_access()
	values = frappe.parse_json(payload) if isinstance(payload, str) else payload
	if not isinstance(values, dict):
		frappe.throw(_("Settings must be an object."))
	unknown = set(values) - SETTINGS_FIELDS
	if unknown:
		frappe.throw(_("Unknown Project health settings: {0}").format(", ".join(sorted(unknown))))
	settings = frappe.get_single(SETTINGS_DOCTYPE)
	for field in SETTINGS_FIELDS:
		if field in values:
			settings.set(field, values[field])
	settings.save()
	return _settings()


def _empty_health():
	return {
		"cost": {"status": "no_data", "over_budget_percent": None},
		"quality": {"status": "no_data", "accepted": 0, "rejected": 0, "pending": 0},
		"schedule": {"status": "no_data", "days_late": None},
	}


def _can_read_project_costs():
	return frappe.session.user == "Administrator" or bool(set(frappe.get_roles()) & set(REPORT_ROLES))


def _cost_summaries(projects):
	"""Batch the four existing cost layers by company; commitments and invoices are not added together."""
	results = {}
	by_company = {}
	for project in projects:
		by_company.setdefault(project.company, []).append(project.name)
	default_head = default_cost_head()
	for company, names in by_company.items():
		layers = {name: {"budget": 0.0, "committed": 0.0, "actual": 0.0} for name in names}
		for rows, key in (
			(get_predesign_rows(names, default_head, False), "budget"),
			(get_committed_rows(company, names, default_head, None, False), "committed"),
			(get_actual_rows(company, names, default_head, None, False, False), "actual"),
		):
			for row in rows:
				if row.get("project") in layers:
					layers[row.project][key] += flt(row.get("amount"))
		for name, amounts in layers.items():
			budget = amounts["budget"]
			if budget <= 0:
				continue
			# PO commitment and PI actual overlap; use the larger exposure instead of double-counting it.
			exposure = max(amounts["committed"], amounts["actual"])
			results[name] = max(0.0, (exposure - budget) * 100.0 / budget)
	return results


def _schedule_summaries(projects):
	results = {}
	today = getdate(nowdate())
	for project in projects:
		if not project.company:
			continue
		rows, _stats = get_schedule_summary({"company": project.company, "project": project.name})
		row = next((item for item in rows if item.get("project") == project.name), None)
		planned_end = (row or {}).get("planned_end") or project.get("expected_end_date")
		if not planned_end:
			continue
		actual_end = (row or {}).get("actual_end")
		if actual_end:
			comparison_date = getdate(actual_end)
		elif (project.get("status") or "").lower() == "completed":
			comparison_date = getdate(planned_end)
		else:
			comparison_date = today
		results[project.name] = max(0, (comparison_date - getdate(planned_end)).days)
	return results


def _quality_counts(project_names):
	"""Count submitted/rejected and draft inspections linked to Project Work Orders or their Job Cards."""
	if not (
		frappe.has_permission("Quality Inspection", "read")
		and frappe.has_permission("Work Order", "read")
		and frappe.has_permission("Job Card", "read")
	):
		return {}
	rows = frappe.db.sql(
		"""
		SELECT COALESCE(direct_wo.project, job_wo.project) AS project,
			qi.status, qi.docstatus, COUNT(*) AS count
		FROM `tabQuality Inspection` qi
		LEFT JOIN `tabWork Order` direct_wo
			ON qi.reference_type = 'Work Order' AND qi.reference_name = direct_wo.name
		LEFT JOIN `tabJob Card` jc
			ON qi.reference_type = 'Job Card' AND qi.reference_name = jc.name
		LEFT JOIN `tabWork Order` job_wo ON jc.work_order = job_wo.name
		WHERE qi.docstatus < 2
			AND COALESCE(direct_wo.project, job_wo.project) IN %(projects)s
		GROUP BY COALESCE(direct_wo.project, job_wo.project), qi.status, qi.docstatus
		""",
		{"projects": tuple(project_names)},
		as_dict=True,
	)
	counts = {}
	for row in rows:
		entry = counts.setdefault(row.project, {"accepted": 0, "rejected": 0, "pending": 0})
		if cint(row.docstatus) == 0:
			entry["pending"] += cint(row.get("count"))
		elif row.status == "Rejected":
			entry["rejected"] += cint(row.get("count"))
		else:
			entry["accepted"] += cint(row.get("count"))
	return counts


@frappe.whitelist(allow_guest=False)
def get_project_health(projects=None):
	"""Return bounded traffic-light summaries for Project records the caller may read."""
	names = frappe.parse_json(projects) if isinstance(projects, str) else projects
	if (
		not isinstance(names, list)
		or len(names) > MAX_PROJECTS
		or any(not isinstance(name, str) for name in names)
	):
		frappe.throw(_("Provide a list of no more than {0} Project names.").format(MAX_PROJECTS))
	names = list(dict.fromkeys(name for name in names if name))
	if not names:
		return {"projects": {}}

	# get_list applies Project permissions before linked metrics are read.
	project_rows = frappe.get_list(
		"Project",
		filters={"name": ["in", names]},
		fields=["name", "company", "status", "expected_end_date"],
		limit_page_length=MAX_PROJECTS,
	)
	projects_by_name = {row.name: row for row in project_rows}
	projects = [projects_by_name[name] for name in names if name in projects_by_name]
	result = {project.name: _empty_health() for project in projects}
	thresholds = _settings()

	if projects and _can_read_project_costs():
		try:
			for name, value in _cost_summaries(projects).items():
				status = _traffic_light(
					value,
					flt(thresholds["cost_warning_percent"]),
					flt(thresholds["cost_critical_percent"]),
				)
				result[name]["cost"] = {"status": status, "over_budget_percent": round(value, 1)}
		except Exception:
			frappe.log_error(title="Project health cost summary failed", message=frappe.get_traceback())

	if projects and _can_read_project_costs():
		try:
			for name, value in _schedule_summaries(projects).items():
				status = _traffic_light(
					value,
					cint(thresholds["schedule_warning_days"]),
					cint(thresholds["schedule_critical_days"]),
				)
				result[name]["schedule"] = {"status": status, "days_late": value}
		except Exception:
			frappe.log_error(title="Project health schedule summary failed", message=frappe.get_traceback())

	try:
		quality = _quality_counts([project.name for project in projects])
		for name, counts in quality.items():
			total = counts["accepted"] + counts["rejected"] + counts["pending"]
			if not total:
				continue
			if counts["rejected"] >= cint(thresholds["quality_rejected_critical_count"]):
				status = "red"
			elif counts["rejected"] or counts["pending"] >= cint(thresholds["quality_pending_warning_count"]):
				status = "orange"
			else:
				status = "green"
			result[name]["quality"] = {"status": status, **counts}
	except Exception:
		frappe.log_error(title="Project health quality summary failed", message=frappe.get_traceback())

	return {"projects": result}
