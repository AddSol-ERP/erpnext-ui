"""PreDesign Cost Variance Summary: one row per Sales Order (drill-down).

Aggregates the four cost layers over the Project behind each Sales Order in
the date range, so the top of the funnel can be scanned and a row clicked
through to the ``PreDesign Cost Variance`` detail report (see the JS
formatter). Layers and grouping live in
``erpnext_ui.planning_api.predesign_queries``.
"""

from frappe import _
from frappe.utils import cint

from erpnext_ui.planning_api.predesign_queries import (
	default_cost_head,
	get_summary_columns,
	get_summary_rows,
	resolve_company,
	summary_unallocated_amount,
)


def execute(filters=None):
	filters = filters or {}
	columns = get_summary_columns()
	rows = get_summary_rows(filters)

	message = None
	if not rows:
		message = _("No submitted Sales Orders match the selected filters.")
	else:
		amount, count = summary_unallocated_amount(resolve_company(filters), default_cost_head())
		if count:
			message = _(
				"{0} purchase lines ({1}) are not allocated to any Project and are excluded "
				"from this summary - run the PreDesign Cost Variance report to review them."
			).format(count, amount)

	return columns, rows, message, None
