"""Operation head / budget-rate backfill, previewed before it is applied.

Three whitelisted helpers, all gated (``REPORT_ROLES`` for reading, System
Manager for writing):

* ``preview_head_backfill()`` - the dry run: every blank custom head/rate
  field a mapping could fill, with the value that would be written. This is
  the "listing of records that would be updated" the rollout requires.
* ``apply_head_backfill()`` - the same list, written.
* ``head_backfill_columns()`` - the columns of the
  ``Operation Head Backfill`` report, which hosts the Apply button.

Rules the apply path never breaks:

* **blank fields only** - a head the site already chose is never replaced;
* **only this app's three custom fields** - the plan is filtered against
  ``master_data.OPERATION_HEAD_FIELDS`` before anything is written, so an
  ERPNext column such as ``hour_rate``, ``operating_cost``,
  ``base_hour_rate`` or ``time_in_mins`` cannot be reached;
* **draft Work Orders only** - a submitted Work Order is history and is
  reported as skipped instead of being rewritten;
* **the budget rate is not seeded** - rates stay blank until somebody sets
  them, because a rate is a reviewed migration, not a default.
"""

import frappe
from frappe import _
from frappe.utils import fmt_money

from erpnext_ui.planning_api.predesign_queries import REPORT_ROLES
from erpnext_ui.planning_events.operations import (
	available_head_fields,
	fill_plan,
	plan_work_order_rows,
)
from erpnext_ui.planning_master_data import (
	OPERATION_BUDGET_RATE_FIELD,
	OPERATION_HEAD_FIELD,
	OPERATION_HEAD_FIELDS,
	OPERATION_HEAD_HINTS,
)

FIELD_LABELS = {
	OPERATION_HEAD_FIELD: "Operation Head",
	OPERATION_BUDGET_RATE_FIELD: "Budget Rate / Hour",
}


def head_backfill_columns():
	"""Columns of the ``Operation Head Backfill`` report."""
	return [
		{"fieldname": "doctype", "label": _("DocType"), "fieldtype": "Data", "width": 150},
		{"fieldname": "name", "label": _("Record"), "fieldtype": "Data", "width": 180},
		{"fieldname": "parent", "label": _("Parent / Work Order"), "fieldtype": "Data", "width": 180},
		{"fieldname": "fieldname", "label": _("Field"), "fieldtype": "Data", "width": 170},
		{"fieldname": "current", "label": _("Current"), "fieldtype": "Data", "width": 140},
		{"fieldname": "proposed", "label": _("Proposed"), "fieldtype": "Data", "width": 170},
		{"fieldname": "status", "label": _("Status"), "fieldtype": "Data", "width": 170},
	]


@frappe.whitelist()
def preview_head_backfill():
	"""Dry run: what ``apply_head_backfill`` would write, and what it skips."""
	_check_read_access()
	return _collect()


@frappe.whitelist()
def apply_head_backfill():
	"""Apply the backfill. System Manager only, blank fields only."""
	_check_read_access()
	_check_write_access()

	# Apply and preview use the same complete plan; the report must expose all
	# submitted Work Order rows that are deliberately left untouched.
	plan = _collect(limit=None)
	changes = [c for c in plan["changes"] if not c["locked"]]
	# Defensive second gate: refuse anything that is not one of ours.
	changes = [c for c in changes if c["fieldname_key"] in OPERATION_HEAD_FIELDS]
	if not changes:
		return {**plan, "applied": 0}

	applied = 0
	for change in changes:
		# Re-read immediately before writing: "blank fields only" is a promise,
		# not a best guess taken from the preview a moment ago.
		current = frappe.db.get_value(change["doctype"], change["name"], change["fieldname_key"])
		if current:
			continue
		frappe.db.set_value(
			change["doctype"],
			change["name"],
			change["fieldname_key"],
			change["proposed"],
			update_modified=False,
		)
		applied += 1

	for doctype in {c["doctype"] for c in changes}:
		frappe.clear_cache(doctype=doctype)
	frappe.db.commit()

	return {**_collect(limit=None), "applied": applied}


# ---------------------------------------------------------------------------
# Access
# ---------------------------------------------------------------------------
def _check_read_access():
	if frappe.session.user == "Administrator":
		return
	if not any(frappe.has_role(role) for role in REPORT_ROLES):
		frappe.throw(
			_("You need one of these roles to use this tool: {0}").format(", ".join(REPORT_ROLES)),
			frappe.PermissionError,
		)


def _check_write_access():
	if frappe.session.user == "Administrator":
		return
	if not frappe.has_role("System Manager"):
		frappe.throw(
			_("Only a System Manager may apply the operation head backfill."),
			frappe.PermissionError,
		)


# ---------------------------------------------------------------------------
# Collection
# ---------------------------------------------------------------------------
def _collect(limit=None):
	changes = []
	changes += _operation_changes()
	changes += _bom_operation_changes()
	changes += _work_order_changes()

	locked = [c for c in changes if c["locked"]]
	visible = changes if limit is None else changes[:limit]
	skipped = locked if limit is None else locked[:limit]

	return {
		"changes": visible,
		"counts": {
			"total": len(changes),
			"fillable": len(changes) - len(locked),
			"skipped_submitted_work_orders": len(locked),
			"shown": len(visible),
		},
		"truncated": limit is not None and len(changes) > len(visible),
		"skipped_submitted": skipped,
		"rate_note": _(
			"The budget rate is never seeded: it stays blank until somebody sets it on "
			"the Operation or on the Routing / BOM row."
		),
	}


def _change(doctype, name, parent, fieldname, current, proposed, locked=False):
	return {
		"doctype": doctype,
		"name": name,
		"parent": parent or "",
		"fieldname": FIELD_LABELS.get(fieldname, fieldname),
		"fieldname_key": fieldname,
		"current": current or "",
		"proposed": proposed,
		"locked": locked,
	}


def _operation_changes():
	"""The hint table applied to blank Operation head fields."""
	fields = [f for f in (OPERATION_HEAD_FIELD,) if frappe.get_meta("Operation", cached=True).has_field(f)]
	if not fields:
		return []

	changes = []
	for operation, (cost_head, _schedule_head) in OPERATION_HEAD_HINTS.items():
		if not frappe.db.exists("Operation", operation):
			continue
		current = frappe.db.get_value("Operation", operation, fields, as_dict=True) or {}
		proposed_by_field = {OPERATION_HEAD_FIELD: cost_head}
		for fieldname in fields:
			value = proposed_by_field.get(fieldname)
			if not value or current.get(fieldname):
				continue
			if frappe.db.exists(_head_doctype(fieldname), value):
				changes.append(_change("Operation", operation, "", fieldname, "", value))
	return changes


def _head_doctype(fieldname):
	return "Operation Head"


def _bom_operation_changes():
	"""Blank Routing / BOM operation rows, resolved against the Routing first."""
	heads = available_head_fields("BOM Operation")
	if not heads:
		return []

	routing_values, bom_routing = _routing_lookup()
	rows = frappe.get_all(
		"BOM Operation",
		filters={"parenttype": ("in", ("BOM", "Routing"))},
		fields=["name", "parent", "parenttype", "operation", "sequence_id"] + heads,
	)

	changes = []
	for row in rows:
		source = None
		if row.parenttype == "BOM":
			source = routing_values.get((bom_routing.get(row.parent), row.operation, row.sequence_id))
		for fieldname, value in fill_plan("BOM Operation", row, source).items():
			changes.append(
				_change("BOM Operation", row.name, row.parent, fieldname, row.get(fieldname), value)
			)
	return changes


def _routing_lookup():
	"""``{(routing, operation, seq): {field: value}}`` and ``{bom: routing}``."""
	heads = available_head_fields("BOM Operation")
	routing_values = {}
	if heads:
		for row in frappe.get_all(
			"BOM Operation",
			filters={"parenttype": "Routing"},
			fields=["parent", "operation", "sequence_id"] + heads,
		):
			values = {h: row.get(h) for h in heads if row.get(h)}
			if values:
				routing_values[(row.parent, row.operation, row.sequence_id)] = values

	bom_routing = {
		row.name: row.routing
		for row in frappe.get_all("BOM", filters={"routing": ("!=", "")}, fields=["name", "routing"])
	}
	return routing_values, bom_routing


def _work_order_changes():
	"""Blank operation snapshots on *draft* Work Orders, plus the skipped ones."""
	heads = available_head_fields("Work Order Operation")
	if not heads:
		return []

	draft = [row.name for row in frappe.get_all("Work Order", filters={"docstatus": 0}, fields=["name"])]
	changes = []
	if draft:
		rows = frappe.get_all(
			"Work Order Operation",
			filters={"parenttype": "Work Order", "parent": ("in", tuple(draft))},
			fields=["name", "parent", "bom", "operation", "sequence_id"] + heads,
		)
		for row, plan in plan_work_order_rows(rows):
			for fieldname, value in plan.items():
				changes.append(
					_change(
						"Work Order Operation", row.name, row.parent, fieldname, row.get(fieldname), value
					)
				)

	# Reported, never written: a submitted Work Order is history.
	for row in _submitted_work_order_blanks(heads):
		for fieldname in heads:
			if row.get(fieldname):
				continue
			changes.append(
				_change(
					"Work Order Operation",
					row.name,
					row.parent,
					fieldname,
					"",
					_("left as is - the Work Order is submitted"),
					locked=True,
				)
			)
	return changes


def _submitted_work_order_blanks(heads):
	"""Rows of a submitted Work Order that still have a blank head field."""
	if not heads:
		return []
	conditions = " OR ".join(f"IFNULL(wo.{h}, '') = ''" for h in heads)
	return frappe.db.sql(
		f"""
		SELECT wo.name, wo.parent, {", ".join(f"wo.{h}" for h in heads)}
		FROM `tabWork Order Operation` wo
		JOIN `tabWork Order` w ON w.name = wo.parent AND w.docstatus = 1
		WHERE wo.parenttype = 'Work Order' AND ({conditions})
			ORDER BY wo.parent, wo.idx
		""",
		as_dict=True,
	)


# ---------------------------------------------------------------------------
# Presentation
# ---------------------------------------------------------------------------
def format_change(change, currency=None):
	"""One change as ``field: current -> proposed`` for a message line."""
	field = change["fieldname"]

	def _fmt(value):
		if not value:
			return _("blank")
		if change["fieldname_key"] == OPERATION_BUDGET_RATE_FIELD and currency:
			return fmt_money(value, currency=currency)
		return str(value)

	return f"{field}: {_fmt(change['current'])} -> {_fmt(change['proposed'])}"


def example_line(plan, limit=3):
	"""The first few changes as text - a preview is easier to trust when it
	shows what it actually means, not only counts."""
	filled = [c for c in plan["changes"] if not c["locked"]]
	if not filled:
		return ""
	lines = [format_change(c) for c in filled[:limit]]
	if plan["counts"]["fillable"] > limit:
		lines.append(_("... and {0} more").format(plan["counts"]["fillable"] - limit))
	return "\n".join(lines)
