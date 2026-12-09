"""Items Without Cost Head: housekeeping list for the bulk assignment tool.

Shows every Item whose ``Item.cost_head`` is blank (the field the whole
variance chain reads). The JS side adds the "Bulk Assign Cost Heads" button
that uploads a sheet, dry-runs it through
``erpnext_ui.planning_api.predesign.assign_cost_heads_from_csv`` and
applies it after the preview.
"""

from frappe import _

from erpnext_ui.planning_api.predesign_queries import (
	get_items_without_cost_head,
	get_items_without_cost_head_columns,
)


def execute(filters=None):
	filters = filters or {}
	rows = get_items_without_cost_head(filters)

	message = None
	if not rows:
		if filters.get("item_group") or filters.get("item_code"):
			message = _("No Items match the selected filters without a Cost Head.")
		else:
			message = _("All enabled Items have a Cost Head.")

	return get_items_without_cost_head_columns(), rows, message
