"""Operator notes on Job Cards, stored in Frappe Activity Log."""
import hashlib
import html
from urllib.parse import urlsplit

import frappe
from frappe import _
from frappe.core.doctype.activity_log.activity_log import ActivityLog
from frappe.utils import cint, now_datetime

SUBJECT = "Job card work activity"


class RetainedActivityLog(ActivityLog):
    @staticmethod
    def clear_old_logs(days=None):
        # Preserve operator work history while keeping normal Frappe retention.
        frappe.db.sql("""delete from `tabActivity Log`
            where modified < date_sub(now(), interval %s day)
            and not (coalesce(reference_doctype, '') = 'Job Card'
                     and coalesce(subject, '') = %s)""", (cint(days) or 90, SUBJECT))


def _card(name, permission):
    card = frappe.get_doc("Job Card", name)
    card.check_permission(permission)
    return card


def _activity(name, permission="read"):
    activity = frappe.get_doc("Activity Log", name)
    if activity.subject != SUBJECT or activity.reference_doctype != "Job Card" or not activity.reference_name:
        frappe.throw(_("Activity not found."), frappe.DoesNotExistError)
    _card(activity.reference_name, permission)
    return activity


def _file_scope(name):
    # A File is attached to Job Card for Frappe's private-file permissions;
    # this stable field value groups files with one Activity Log entry.
    return "job_activity_" + hashlib.sha256(name.encode()).hexdigest()


def _files(activity):
    return frappe.get_all("File", filters={"attached_to_doctype": "Job Card", "attached_to_name": activity.reference_name,
        "attached_to_field": _file_scope(activity.name)}, fields=["name", "file_name", "file_url"], order_by="creation asc")


@frappe.whitelist()
def list_activities(job_card, start=0):
    _card(job_card, "read")
    start = max(cint(start), 0)
    rows = frappe.get_all("Activity Log", filters={"reference_doctype": "Job Card", "reference_name": job_card, "subject": SUBJECT},
        fields=["name", "content", "user", "full_name", "communication_date", "creation"],
        order_by="creation desc, name desc", start=start, page_length=51)
    more = len(rows) > 50
    for row in rows[:50]:
        row["content"] = html.unescape(row.content or "")
        row["attachments"] = _files(frappe._dict(name=row.name, reference_name=job_card))
    return {"activities": rows[:50], "has_more": more}


@frappe.whitelist(methods=["POST"])
def create_activity(job_card, description):
    _card(job_card, "write")
    description = (description or "").strip()
    if not description or len(description) > 5000:
        frappe.throw(_("Enter an activity description of up to 5000 characters."))
    doc = frappe.get_doc({"doctype": "Activity Log", "subject": SUBJECT, "content": frappe.utils.escape_html(description),
        "reference_doctype": "Job Card", "reference_name": job_card, "user": frappe.session.user,
        "communication_date": now_datetime()})
    doc.insert(ignore_permissions=True)
    return {"name": doc.name}


@frappe.whitelist(methods=["POST"])
def add_attachment(activity, url=None):
    entry = _activity(activity, "write")
    if entry.user != frappe.session.user and frappe.session.user != "Administrator":
        frappe.throw(_("Only the activity author can add attachments."), frappe.PermissionError)
    values = {"doctype": "File", "attached_to_doctype": "Job Card", "attached_to_name": entry.reference_name,
        "attached_to_field": _file_scope(entry.name), "is_private": 1}
    if url:
        parsed = urlsplit(url.strip())
        if parsed.scheme not in ("http", "https") or not parsed.netloc or parsed.username or parsed.password:
            frappe.throw(_("Enter a valid HTTP or HTTPS link."))
        values.update(file_url=url.strip(), file_name=url.strip()[:140])
    else:
        uploaded = frappe.request.files.get("file")
        if isinstance(uploaded, list):
            uploaded = uploaded[0] if uploaded else None
        if not uploaded or not uploaded.filename:
            frappe.throw(_("Select a file to upload."))
        values.update(file_name=uploaded.filename, content=uploaded.read())
        if not values["content"]:
            frappe.throw(_("The uploaded file is empty."))
    file_doc = frappe.get_doc(values)
    file_doc.insert(ignore_permissions=True)
    return {"name": file_doc.name, "file_url": file_doc.file_url, "file_name": file_doc.file_name}
