# Copyright (c) 2026, Addition Solutions and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class PreDesignCostItem(Document):
	"""One cost line of a PreDesign Cost.

	``amount`` and ``line_type`` are derived in the parent controller
	(``predesign_cost.py``): the row cannot recalculate itself without the
	header currency, and the line type belongs to the Cost Head master.
	"""
