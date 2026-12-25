"""Site-configurable additional fields on Quality Inspection forms."""

import frappe
from frappe import _
from frappe.utils import cint

SETTINGS_DOCTYPE = "UI Quality Inspection Settings"
FIELD_CONFIG_DOCTYPE = "UI Quality Inspection Field"
ALLOWED_FIELD_TYPES = {
	"Check",
	"Currency",
	"Data",
	"Date",
	"Datetime",
	"Float",
	"Int",
	"Link",
	"Percent",
	"Select",
	"Small Text",
	"Text",
	"Time",
}


@frappe.whitelist(allow_guest=False, methods=["POST"])
def update_quality_inspection_parameter(
	name, parameter, parameter_group="", description="", custom_response_config=""
):
	"""Rename the autoname field and save edits in one request transaction."""
	doctype = "Quality Inspection Parameter"
	parameter = str(parameter or "").strip()
	if not parameter:
		frappe.throw(_("Parameter is required."))
	doc = frappe.get_doc(doctype, name)
	doc.check_permission("write")
	# A normal save resets `parameter` to `name` (autoname: field:parameter).
	# Frappe's rename also updates references in templates and inspections.
	if parameter != name:
		name = frappe.rename_doc(doctype, name, parameter, merge=False)
		doc = frappe.get_doc(doctype, name)
	doc.update(
		{
			"parameter_group": parameter_group,
			"description": description,
			"custom_response_config": custom_response_config,
		}
	)
	doc.save()
	return doc.as_dict()


TRACE_FIELDS = {
	"mtcNo": ("custom_mtc_no", "MTC No."),
	"heatNo": ("custom_heat_no", "Heat No."),
}


def trace_key(field):
	if field.fieldtype not in ("Data", "Small Text", "Text"):
		return None
	for key in TRACE_FIELDS:
		for value in (field.fieldname, field.label):
			token = (value or "").lower().removeprefix("custom_").replace("_", "").replace(" ", "").rstrip(".")
			if token in (key.lower(), key.lower().removesuffix("no") + "number"):
				return key
	return None


def get_field_catalog():
	"""Return editable custom fields available on this site's Quality Inspection."""
	if not frappe.db.exists("DocType", SETTINGS_DOCTYPE):
		return []

	# Meta includes both site customizations and any equivalent native fields.
	fields = frappe.get_meta("Quality Inspection").fields
	return [
		{
			"fieldname": row.fieldname,
			"label": row.label or row.fieldname,
			"fieldtype": row.fieldtype,
			"options": row.options or "",
			"required_by_doctype": bool(row.reqd),
			"trace_key": trace_key(row),
		}
		for row in fields
		if row.fieldtype in ALLOWED_FIELD_TYPES and not row.read_only and not row.hidden
		and (row.get("is_custom_field") or trace_key(row))
	]


def sync_field_catalog(settings=None):
	"""Add newly-created Quality Inspection custom fields without changing choices."""
	settings = settings or frappe.get_single(SETTINGS_DOCTYPE)
	existing = {row.fieldname: row for row in settings.get("additional_fields", [])}
	changed = False
	for field in get_field_catalog():
		row = existing.get(field["fieldname"])
		if row:
			for key in ("label", "fieldtype", "options"):
				if row.get(key) != field[key]:
					row.set(key, field[key])
					changed = True
		else:
			settings.append(
				"additional_fields",
				{
					"fieldname": field["fieldname"],
					"label": field["label"],
					"fieldtype": field["fieldtype"],
					"options": field["options"],
					"enabled": int(bool(field["trace_key"])),
					"mandatory": 0,
					"display_order": len(existing) + 1,
				},
			)
			existing[field["fieldname"]] = settings.additional_fields[-1]
			changed = True
	return settings, changed


@frappe.whitelist(allow_guest=False)
def get_quality_inspection_field_config():
	"""Return configured fields and the available custom-field catalog."""
	if frappe.session.user == "Guest":
		frappe.throw(_("Please sign in to access Quality Inspection fields."), frappe.PermissionError)

	settings, changed = sync_field_catalog()
	if settings.is_new() or changed:
		settings.save(ignore_permissions=True)
	configured = {row.fieldname: row for row in settings.get("additional_fields", [])}
	result = []
	for field in get_field_catalog():
		row = configured.get(field["fieldname"])
		if not row:
			continue
		result.append(
			{
				**field,
				"enabled": bool(row.enabled),
				"mandatory": bool(row.mandatory),
				"display_order": row.display_order or 0,
			}
		)
	return {
		"catalog": result,
		"pending_inspection_warehouse": settings.get("pending_inspection_warehouse") or "",
	}


@frappe.whitelist(allow_guest=False)
def get_completed_incoming_inspections(reference_type, reference_name):
	"""Return submitted Incoming Inspection identities for one source document."""
	if not reference_type or not reference_name:
		return {"rows": []}
	if not frappe.has_permission("Quality Inspection", "read"):
		frappe.throw(_("You do not have permission to read Quality Inspections."), frappe.PermissionError)
	if not frappe.db.exists("DocType", reference_type):
		frappe.throw(_("Reference type {0} does not exist.").format(reference_type))
	if not frappe.db.exists(reference_type, reference_name):
		frappe.throw(_("Reference document {0} does not exist.").format(reference_name))
	reference_doc = frappe.get_doc(reference_type, reference_name)
	if not frappe.has_permission(reference_type, "read", doc=reference_doc):
		frappe.throw(_("You do not have permission to read this reference document."), frappe.PermissionError)

	return {
		"rows": frappe.get_list(
			"Quality Inspection",
			filters={
				"inspection_type": "Incoming",
				"reference_type": reference_type,
				"reference_name": reference_name,
				"docstatus": 1,
			},
			fields=["item_code", "batch_no", "item_serial_no"],
			limit_page_length=0,
		),
	}


INCOMING_REFERENCE_TYPES = {"Purchase Receipt", "Purchase Invoice", "Subcontracting Receipt"}


def _has_submitted_incoming(reference_type, reference_name, item_code, serial_no="", batch_no="", exclude="", lock=False):
	"""Match the most specific tracking identity, within the source document."""
	conditions = ["inspection_type = 'Incoming'", "docstatus = 1", "reference_type = %s", "reference_name = %s", "item_code = %s", "name != %s"]
	values = [reference_type, reference_name, item_code, exclude or ""]
	if serial_no:
		conditions.append("item_serial_no = %s")
		values.append(serial_no)
	elif batch_no:
		conditions.extend(["coalesce(item_serial_no, '') = ''", "batch_no = %s"])
		values.append(batch_no)
	else:
		conditions.extend(["coalesce(item_serial_no, '') = ''", "coalesce(batch_no, '') = ''"])
	query = "select name from `tabQuality Inspection` where " + " and ".join(conditions) + " limit 1"
	return bool(frappe.db.sql(query + (" for update" if lock else ""), values))


@frappe.whitelist(allow_guest=False)
def check_scanned_incoming_duplicate(reference_type, reference_name, item_code, serial_no="", batch_no=""):
	if reference_type not in INCOMING_REFERENCE_TYPES or not reference_name or not item_code:
		frappe.throw(_("A valid incoming reference and item are required."))
	frappe.has_permission("Quality Inspection", "create", throw=True)
	frappe.get_doc(reference_type, reference_name).check_permission("read")
	return {"duplicate": _has_submitted_incoming(reference_type, reference_name, item_code, serial_no, batch_no)}


def validate_incoming_duplicate(doc, method=None):
	if doc.get("inspection_type") != "Incoming" or doc.get("reference_type") not in INCOMING_REFERENCE_TYPES or not doc.get("reference_name") or not doc.get("item_code"):
		return
	# Serialize concurrent submissions for the same reference before checking.
	if not frappe.db.get_value(doc.reference_type, doc.reference_name, "name", for_update=True):
		frappe.throw(_("The inspection reference no longer exists."))
	if _has_submitted_incoming(doc.reference_type, doc.reference_name, doc.item_code, doc.get("item_serial_no"), doc.get("batch_no"), doc.name, lock=True):
		frappe.throw(_("A submitted incoming Quality Inspection already exists for this item and tracking on the reference."))



@frappe.whitelist(allow_guest=False)
def submit_serial_inspections(payload, serials):
	"""Submit identical readings as individual inspections in one transaction."""
	payload = frappe.parse_json(payload) if isinstance(payload, str) else payload
	serials = frappe.parse_json(serials) if isinstance(serials, str) else serials
	if not isinstance(payload, dict) or not isinstance(serials, list) or len(serials) < 2 or len(serials) > 200:
		frappe.throw(_("Select between 2 and 200 serial numbers."))
	if any(not isinstance(s, str) or not s.strip() for s in serials):
		frappe.throw(_("Invalid serial number."))
	allowed_fields = {"item_code", "batch_no", "quality_inspection_template", "inspection_type", "reference_type", "reference_name", "sample_size", "remarks", "status", "readings"}
	allowed_fields.update(field["fieldname"] for field in get_field_catalog())
	payload = {key: value for key, value in payload.items() if key in allowed_fields}
	serials = [s.strip() for s in serials]
	if len(set(serials)) != len(serials):
		frappe.throw(_("Serial numbers must be unique."))
	ref_type, ref_name = payload.get("reference_type"), payload.get("reference_name")
	if payload.get("inspection_type") != "Incoming" or ref_type not in INCOMING_REFERENCE_TYPES or not ref_name or not payload.get("item_code"):
		frappe.throw(_("A valid incoming reference and item are required."))
	frappe.has_permission("Quality Inspection", "create", throw=True)
	frappe.has_permission("Quality Inspection", "submit", throw=True)
	reference = frappe.get_doc(ref_type, ref_name)
	reference.check_permission("read")
	# Lock the source before validating, matching the duplicate-check hook.
	frappe.db.get_value(ref_type, ref_name, "name", for_update=True)
	allowed = set()
	for row in reference.get("items") or []:
		if row.get("item_code") != payload["item_code"]:
			continue
		batch = row.get("batch_no") or ""
		if not payload.get("batch_no") or not batch or batch == payload["batch_no"]:
			allowed.update(s.strip() for s in (row.get("serial_no") or "").replace(",", "\n").splitlines() if s.strip())
		if row.get("serial_and_batch_bundle"):
			bundle = frappe.get_doc("Serial and Batch Bundle", row.serial_and_batch_bundle)
			bundle.check_permission("read")
			for entry in bundle.get("entries") or []:
				entry_batch = entry.get("batch_no") or batch
				if entry.get("serial_no") and (not entry.get("item_code") or entry.item_code == payload["item_code"]) and (not payload.get("batch_no") or entry_batch == payload["batch_no"]):
					allowed.add(entry.serial_no)
	if not set(serials).issubset(allowed):
		frappe.throw(_("One or more serial numbers do not belong to the selected item and batch on the reference."))
	names = []
	for serial in serials:
		data = dict(payload, doctype="Quality Inspection", item_serial_no=serial)
		doc = frappe.get_doc(data)
		doc.insert()
		doc.submit()
		names.append(doc.name)
	return {"names": names}


@frappe.whitelist(allow_guest=False)
def save_quality_inspection_field_config(payload=None, pending_inspection_warehouse=None):
	"""Save field visibility, requiredness and the pending-inspection warehouse.

	The warehouse is only written when the argument is present. An omitted
	argument means "leave it alone", which keeps older callers that only send
	field rows from clearing a site's configured warehouse by accident.
	"""
	if not {"System Manager", "Administrator"}.intersection(frappe.get_roles()):
		frappe.throw(
			_("Only System Managers can change Quality Inspection UI settings."), frappe.PermissionError
		)

	if isinstance(payload, str):
		payload = frappe.parse_json(payload)
	if not isinstance(payload, list):
		frappe.throw(_("Field configuration must be a list."))

	catalog = {field["fieldname"]: field for field in get_field_catalog()}
	seen = set()
	settings = frappe.get_single(SETTINGS_DOCTYPE)

	if pending_inspection_warehouse is not None:
		pending_inspection_warehouse = str(pending_inspection_warehouse or "").strip()
		if pending_inspection_warehouse:
			if not frappe.db.exists("Warehouse", pending_inspection_warehouse):
				frappe.throw(_("Warehouse {0} does not exist.").format(pending_inspection_warehouse))
			if frappe.db.get_value("Warehouse", pending_inspection_warehouse, "is_group"):
				frappe.throw(_("Choose a warehouse, not a warehouse group."))
		settings.pending_inspection_warehouse = pending_inspection_warehouse or None

	settings.set("additional_fields", [])
	for row in payload:
		if not isinstance(row, dict):
			frappe.throw(_("Each field configuration must be an object."))
		fieldname = str(row.get("fieldname") or "")
		field = catalog.get(fieldname)
		if not field:
			frappe.throw(_("Field {0} is no longer available on Quality Inspection.").format(fieldname))
		if fieldname in seen:
			frappe.throw(_("Duplicate field configuration: {0}.").format(fieldname))
		seen.add(fieldname)
		settings.append(
			"additional_fields",
			{
				**field,
				"enabled": cint(row.get("enabled")),
				"mandatory": cint(row.get("mandatory")) and not field["required_by_doctype"],
				"display_order": cint(row.get("display_order")),
			},
		)
	settings.save()
	return {"ok": True}
