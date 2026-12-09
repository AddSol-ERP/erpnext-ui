# Copyright (c) 2026, Addition Solutions and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class PreDesignOperationEstimate(Document):
	"""One planned operation line of a PreDesign Cost.

	``amount`` is derived in the parent controller (``predesign_cost.py``):
	the row cannot calculate itself without the header currency, exactly like
	``PreDesign Cost Item``.
	"""
