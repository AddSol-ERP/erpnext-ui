"""Operation Head Backfill: the dry run, and the button that applies it.

Nothing is written by running the report - it only lists the blank custom head
and budget-rate fields a mapping could fill, plus the records that are
deliberately left alone. ``erpnext_ui.planning_api.operations`` holds all
the rules; this file only wires the report protocol.
"""

from frappe import _

from erpnext_ui.planning_api.operations import (
	example_line,
	head_backfill_columns,
	preview_head_backfill,
)


def execute(filters=None):
	plan = preview_head_backfill()

	rows = []
	for change in plan["changes"]:
		rows.append(
			{
				**change,
				"status": _("Will be updated")
				if not change["locked"]
				else _("Skipped - Work Order is submitted"),
			}
		)

	return head_backfill_columns(), rows, _message(plan)


def _message(plan):
	counts = plan["counts"]
	lines = [
		_(
			"{0} field(s) would be filled; {1} shown. Blank fields only - nothing already set is replaced."
		).format(counts["fillable"], counts["shown"]),
		plan["rate_note"],
	]
	example = example_line(plan)
	if example:
		lines.append(_("First changes:\n{0}").format(example))
	if counts["skipped_submitted_work_orders"]:
		lines.append(
			_(
				"{0} field(s) on submitted Work Orders are listed but never written; "
				"the operation cost report falls back to the Operation master for those."
			).format(counts["skipped_submitted_work_orders"])
		)
	if plan["truncated"]:
		lines.append(_("The list is truncated - only the first rows are shown."))
	return "\n".join(lines)
