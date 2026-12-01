import frappe
from frappe.model.document import Document


class UIOperationApprovalEvent(Document):
	def validate(self):
		if not self.is_new():
			frappe.throw("Approval transactions cannot be modified.")

	def on_trash(self):
		frappe.throw("Approval transactions cannot be deleted.")


def has_permission(doc, ptype=None, user=None, debug=False):
	"""An event is visible only to a user who can read its job card."""
	user = user or frappe.session.user
	if not doc or not user or user == "Guest" or (ptype and ptype not in ("read", "select", "print")):
		return False
	try:
		return bool(doc.get("job_card") and frappe.has_permission("Job Card", "read", doc=doc.get("job_card"), user=user))
	except Exception:
		return False


def permission_query_conditions(user=None):
	"""Filter Desk lists using the reader's Job Card permissions."""
	user = user or frappe.session.user
	if not user or user == "Guest":
		return "1=0"
	try:
		cards = frappe.get_list("Job Card", user=user, pluck="name", limit_page_length=0)
		allowed = [name for name in cards if frappe.has_permission("Job Card", "read", doc=name, user=user)]
		if not allowed:
			return "1=0"
		return "`tabUI Operation Approval Event`.`job_card` in ({})".format(", ".join(frappe.db.escape(name) for name in allowed))
	except Exception:
		return "1=0"
