# Copyright (c) 2026, Addition Solutions and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class PreDesignCostSettings(Document):
	"""Single doctype: feature switches for PreDesign Cost (see PREDESIGN_COST.md).

	Read-mostly: only System Manager writes. The defaults live on the fields,
	so an unread settings record behaves like "everything off". The starter
	default Cost Head is assigned after the Cost Head master has been seeded.
	"""
