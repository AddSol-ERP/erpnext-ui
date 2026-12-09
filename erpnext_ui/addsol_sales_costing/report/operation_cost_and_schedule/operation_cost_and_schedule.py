"""Operation Cost and Schedule: planned versus actual schedule and cost, grouped by Project and Operation Head.

One row per Project + Operation Head. All matching Work Order operations and Job Card actuals are aggregated under that head; plan-only heads remain visible. The merge rules live in ``erpnext_ui.planning_api.operation_queries``; this file wires the report protocol.

The PreDesign Cost Variance report is untouched by this one: material and
operation heads are never mixed in a grouping.
"""

from erpnext_ui.planning_api.operation_queries import (
	build_detail_message,
	get_detail_columns,
	get_detail_rows,
)


def execute(filters=None):
	rows, stats = get_detail_rows(filters)
	return get_detail_columns(), rows, build_detail_message(stats)
