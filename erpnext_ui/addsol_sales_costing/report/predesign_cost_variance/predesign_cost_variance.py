"""PreDesign Cost Variance: PreDesign vs BOM vs committed PO vs actual PI.

One row per Cost Head (optionally per item) for a single Project, with the
two special allocation rows (``Unallocated``,
``Unallocated / Not in PreDesign``) and a Total row. All the SQL and the
merge rules live in ``erpnext_ui.planning_api.predesign_queries``;
this controller only wires the report protocol:

columns, rows, message, chart (a sequence - ``generate_report_result()``
unpacks it positionally).
"""

from frappe import _
from frappe.utils import cint

from erpnext_ui.planning_api.predesign_queries import (
	build_variance_message,
	get_variance_chart,
	get_variance_columns,
	get_variance_rows,
)


def execute(filters=None):
	filters = filters or {}
	columns = get_variance_columns(bool(cint(filters.get("show_item_detail"))))
	rows = get_variance_rows(filters)
	message = build_variance_message(filters, rows)
	chart = get_variance_chart(rows)
	return columns, rows, message, chart
