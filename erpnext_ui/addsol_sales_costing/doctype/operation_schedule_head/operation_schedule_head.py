# Copyright (c) 2026, Addition Solutions and contributors
# For license information, please see license.txt

from frappe import _, throw
from frappe.model.document import Document


class OperationScheduleHead(Document):
	"""Schedule phase for operation estimates (Coil Winding, Tanking, Testing, ...).

	Separate from ``Operation Cost Head`` on purpose: the cost grouping answers
	"what kind of effort is this" while the schedule grouping answers "which
	phase of the build is this", and the two do not share rows.
	"""

	def validate(self):
		own_name = self.name or self.operation_schedule_head_name
		if own_name and self.parent_operation_schedule_head == own_name:
			throw(_("An Operation Schedule Head cannot be its own parent."))
