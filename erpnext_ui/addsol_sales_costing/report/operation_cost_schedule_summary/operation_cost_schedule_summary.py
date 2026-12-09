"""Operation Cost Schedule Summary: one row per Project, plus a Total.

Roll-up of ``Operation Cost and Schedule`` - the same rows, grouped by
Project, so the two reports can never disagree. Material heads are not part
of this roll-up; the PreDesign Cost Variance Summary owns those.
"""

from erpnext_ui.planning_api.operation_queries import (
	build_detail_message,
	get_summary_columns,
	get_summary_rows,
)


def execute(filters=None):
	rows, stats = get_summary_rows(filters)
	return get_summary_columns(), rows, build_detail_message(stats)
