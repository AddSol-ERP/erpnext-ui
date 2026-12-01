"""Personal inbox backed by Frappe's existing Notification Log."""

import frappe
from frappe import _
from frappe.utils import cint, strip_html


def _user():
    user = frappe.session.user
    if not user or user == "Guest":
        frappe.throw(_("Please sign in"), frappe.PermissionError)
    return user


def _visible_reference(row, user):
    if not row.document_type or not row.document_name:
        return True
    try:
        doc = frappe.get_doc(row.document_type, row.document_name)
        return bool(frappe.has_permission(row.document_type, "read", doc=doc, user=user))
    except Exception:
        return False


@frappe.whitelist(allow_guest=False)
def list_notifications(start=0, limit=20):
    user = _user()
    start = max(0, cint(start))
    limit = min(50, max(1, cint(limit)))
    filters = {"for_user": user}
    rows = frappe.get_all(
        "Notification Log", filters=filters,
        fields=["name", "subject", "type", "document_type", "document_name", "read", "creation"],
        order_by="creation desc, name desc", start=start, page_length=limit,
    )
    for row in rows:
        if not _visible_reference(row, user):
            row.subject = _("This notification is no longer available")
            row.document_type = None
            row.document_name = None
        else:
            row.subject = strip_html(row.subject or "")
    return {"items": rows, "unread": frappe.db.count("Notification Log", {**filters, "read": 0})}


@frappe.whitelist(allow_guest=False, methods=["POST"])
def mark_read(name=None, all_items=0):
    user = _user()
    if cint(all_items):
        frappe.db.set_value("Notification Log", {"for_user": user, "read": 0}, "read", 1, update_modified=False)
    else:
        if not name or not frappe.db.exists("Notification Log", {"name": name, "for_user": user}):
            frappe.throw(_("Notification not found"), frappe.DoesNotExistError)
        frappe.db.set_value("Notification Log", name, "read", 1, update_modified=False)
    return {"ok": True}


@frappe.whitelist(allow_guest=False)
def realtime_config():
    """Return the authenticated site namespace used by Frappe Socket.IO."""
    _user()
    return {"site": frappe.local.site}


def publish_inbox_event(doc, method=None):
    """Notify only the recipient after commit; document details remain permission-checked on fetch."""
    if doc.for_user:
        frappe.publish_realtime("erpnext_ui_inbox", {"name": doc.name}, user=doc.for_user, after_commit=True)
