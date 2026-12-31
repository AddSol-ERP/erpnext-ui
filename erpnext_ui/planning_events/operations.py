"""Head and budget-rate inheritance for Routing / BOM / Work Order rows.

ERPNext moves operation rows through three *explicit* field lists:

* ``BOM.get_routing()`` copies Routing rows into the BOM
  (``sequence_id, operation, workstation, workstation_type, description,
  time_in_mins, batch_size, operating_cost, idx, hour_rate,
  set_cost_based_on_bom_qty, fixed_time``);
* ``WorkOrder.set_work_order_operations()`` copies BOM rows into the Work
  Order the same way;
* neither knows anything about a custom field.

So the heads and the budget rate stop at every hop. These hooks re-fill only
the blanks afterwards. Two properties make that safe:

1. Frappe composes ``controller.validate`` first and the ``doc_events``
   handler second (``frappe.model.document.compose``), so the ERPNext
   controller has already finished - including ``set_routing_operations()``
   and ``set_work_order_operations()`` when those run.
2. Every write is planned by :func:`fill_plan` (blank fields only) and applied
   while the document is still editable, so a re-save can never replace a
   value the site maintained. The Work Order hook also refuses to run on a
   submitted document at all.

``fill_plan`` / ``apply_fill_plan`` are deliberately free of side effects so
``api.operations`` can reuse them for its dry run.
"""

import frappe
from frappe.utils import cint, flt

from erpnext_ui.planning_master_data import (
	OPERATION_HEAD_FIELDS,
	get_operation_defaults,
)

PROGRESS_FIELDS = ("custom_operation_percent", "custom_finance_percent")


def sync_routing_operation_heads(doc, event=None):
	"""Routing.validate: every row inherits its heads and rate from the Operation."""
	_totals = dict.fromkeys(PROGRESS_FIELDS, 0)
	previous = doc.get_doc_before_save()
	old_rows = {row.name: row for row in (previous.get("operations") or [])} if previous else {}
	for row in doc.get("operations") or []:
		_fill(row)
		for fieldname in PROGRESS_FIELDS:
			value = row.get(fieldname)
			if value in (None, ""):
				continue
			if flt(value) != cint(value) or not 0 <= cint(value) <= 100:
				frappe.throw(
					f"{row.operation}: {fieldname.replace('_', ' ')} must be a whole number from 0 to 100."
				)
			_totals[fieldname] += cint(value)
		old = old_rows.get(row.name)
		for field, point in (("custom_before_start_template", "Before Start"), ("custom_after_work_template", "After Work")):
			value = row.get(field)
			if value and (not old or old.get(field) != value):
				template = frappe.get_doc("UI Operation Approval Template", value)
				template.check_permission("read")
				if not template.enabled or template.approval_point != point:
					frappe.throw(f"Select an enabled {point} hold point.")
		if row.get("custom_approval_template") and (not old or old.get("custom_approval_template") != row.get("custom_approval_template")):
			template = frappe.get_doc("UI Operation Approval Template", row.custom_approval_template)
			template.check_permission("read")
			if not template.enabled:
				frappe.throw("Select an enabled approval rule.")
	for fieldname, total in _totals.items():
		if total > 100:
			label = "Operational" if fieldname == "custom_operation_percent" else "Financial"
			frappe.throw(f"Total {label} progress across Routing operations cannot exceed 100% (current total: {total}%).")


def sync_bom_operation_heads(doc, event=None):
	"""BOM.validate: rows inherit from the Routing row, then from the Operation.

	The Routing match comes first because that is where an estimator curated
	the values; the Operation master only covers rows with no (not-yet-copied)
	Routing counterpart.
	"""
	if doc.docstatus == 2:
		return

	rows = doc.get("operations") or []
	if not rows:
		return

	routing_rows = routing_operation_rows(doc.get("routing")) if doc.get("routing") else []
	for row, source in _pair_by_key(rows, routing_rows):
		_fill(row, source)
		_copy_progress(row, source)


def sync_work_order_operation_snapshots(doc, event=None):
	"""Work Order.validate: snapshot heads and rate onto the operation rows.

	``docstatus != 0`` returns immediately - a submitted Work Order is
	history, and rewriting it would silently change what the operation cost
	report says happened.

	Rows are matched to their BOM rows by grouping on the row's own ``bom``
	field, because ``set_work_order_operations()`` concatenates several BOMs
	for a multi-level BOM and then renumbers ``idx`` across the whole list.
	Within one BOM the relative order is preserved, so a position match is
	exact when the counts agree; otherwise ``(operation, sequence_id)`` is
	tried.
	"""
	if doc.docstatus != 0:
		return

	for row, plan in plan_work_order_rows(doc.get("operations") or []):
		apply_fill_plan(row, plan)
	# The standard Work Order copy field list omits custom values, so pair the
	# source BOM rows again and snapshot progress before the Work Order is saved.
	for row, source in plan_work_order_sources(doc.get("operations") or []):
		_copy_progress(row, source)


def plan_work_order_rows(rows, doctype="Work Order Operation"):
	"""``[(row, plan)]`` for raw Work Order operation rows.

	Shared by the Work Order hook above and the dry run in
	``api.operations``, so what the preview promises is exactly what a save
	would write. ``rows`` must carry ``bom``, ``operation`` and
	``sequence_id``.
	"""
	groups = {}
	for row in rows:
		groups.setdefault(row.get("bom") or "", []).append(row)

	plans = []
	for bom_name, group in groups.items():
		source = bom_operation_rows(bom_name) if bom_name else []
		for row, match in _pair_by_position(group, source):
			plans.append((row, fill_plan(doctype, row, match)))
	return plans


def plan_work_order_sources(rows):
	"""Pair draft Work Order rows with BOM rows for progress snapshots."""
	groups = {}
	for row in rows:
		groups.setdefault(row.get("bom") or "", []).append(row)
	return [
		(row, source)
		for bom_name, group in groups.items()
		for row, source in _pair_by_position(group, bom_operation_rows(bom_name) if bom_name else [])
	]


# ---------------------------------------------------------------------------
# Matching
# ---------------------------------------------------------------------------
def _pair_by_position(group, source):
	"""Row -> source pairs inside one BOM: by order, then by (operation, seq)."""
	if source and len(source) == len(group):
		return list(zip(group, source))
	return _pair_by_key(group, source)


def _pair_by_key(group, source):
	"""Row -> source pairs keyed by ``(operation, sequence_id)``.

	Used for Routing rows (no positional guarantee once a BOM was re-sorted)
	and as the fallback when a BOM holds a different number of rows than its
	Routing. Unmatched rows get ``None`` and fall through to the Operation
	master.
	"""
	buckets = {}
	for row in source or []:
		buckets.setdefault(_key(row), []).append(row)

	pairs = []
	for row in group:
		bucket = buckets.get(_key(row))
		pairs.append((row, bucket.pop(0) if bucket else None))
	return pairs


def _key(row):
	return (row.get("operation"), row.get("sequence_id"))


# ---------------------------------------------------------------------------
# Row readers
# ---------------------------------------------------------------------------
def routing_operation_rows(routing_name):
	"""The Routing's operation rows, including the custom head columns."""
	return frappe.get_all(
		"BOM Operation",
		filters={"parenttype": "Routing", "parent": routing_name},
		fields=["operation", "sequence_id", "idx"] + available_head_fields("BOM Operation"),
		order_by="sequence_id asc, idx asc",
	)


def bom_operation_rows(bom_name):
	"""The BOM's own operation rows, in the order
	``WorkOrder.set_work_order_operations()`` copied them."""
	return frappe.get_all(
		"BOM Operation",
		filters={"parenttype": "BOM", "parent": bom_name},
		fields=["operation", "sequence_id", "idx"] + available_head_fields("BOM Operation"),
		order_by="idx asc",
	)


def available_head_fields(doctype):
	"""The custom head/rate/progress columns that exist on ``doctype`` right now."""
	meta = frappe.get_meta(doctype, cached=True)
	return [fieldname for fieldname in (*OPERATION_HEAD_FIELDS, *PROGRESS_FIELDS) if meta.has_field(fieldname)]


# ---------------------------------------------------------------------------
# Blank-only fill
# ---------------------------------------------------------------------------
def fill_plan(doctype, row, source=None):
	"""``{fieldname: value}`` that would be written into ``row``.

	Blank fields only. ``source`` is the more specific upstream row (a Routing
	row for a BOM row, a BOM row for a Work Order row); whatever it cannot
	answer falls back to the Operation master.

	``hour_rate`` is deliberately *not* used as a last resort here. The budget
	rate is a reviewed number: writing a Workstation rate into it would turn a
	fallback into data and make a migration silently invent rates. The reports
	apply that fallback at read time instead and label it (``Rate Source``), so
	nothing has to be undone later.
	"""
	plan = {}
	for fieldname in available_head_fields(doctype):
		if row.get(fieldname):
			continue
		value = (source or {}).get(fieldname) or _operation_default(row.get("operation"), fieldname)
		if value:
			plan[fieldname] = value
	return plan


def apply_fill_plan(row, plan):
	"""Write ``plan`` onto ``row``, still refusing to replace a non-blank value."""
	for fieldname, value in plan.items():
		if not row.get(fieldname):
			row.set(fieldname, value)


def _operation_default(operation, fieldname):
	return dict(zip(OPERATION_HEAD_FIELDS, get_operation_defaults(operation))).get(fieldname)


def _fill(row, source=None):
	apply_fill_plan(row, fill_plan(row.doctype, row, source))


def _copy_progress(row, source):
	"""Copy explicit zeroes too; custom progress fields have no Operation defaults."""
	if not source:
		return
	for fieldname in PROGRESS_FIELDS:
		if row.get(fieldname) in (None, "") and source.get(fieldname) not in (None, ""):
			row.set(fieldname, source.get(fieldname))
