"""Idempotent master-data seeding.

Everything here follows the same contract as ``ensure_cost_heads``: create
what is missing, never touch what already exists, and never overwrite a value
a user has set. Nothing in this module imports another app - the operation
name hints below are plain data that simply do not match anything on sites
that never seeded those Operations.
"""

import frappe

# Order is the report order; Other / Unclassified is the default bucket.
COST_HEADS = [
	("PICC", "Material"),
	("Bunch Conductor", "Material"),
	("CTC", "Material"),
	("Earthing Copper Flat", "Material"),
	("Connection Cable", "Material"),
	("PCB Components", "Material"),
	("Moulded Components", "Material"),
	("Perma-wood Components", "Material"),
	("Core Material", "Material"),
	("OLTC", "Material"),
	("Fiber Optic Temp Sensor", "Material"),
	("DGA", "Service"),
	("Online Drying", "Service"),
	("Main Tank", "Material"),
	("Frame Parts", "Material"),
	("Core Shunts", "Material"),
	("Radiators", "Material"),
	("Rollers", "Material"),
	("HV Bushings", "Material"),
	("LV Bushings", "Material"),
	("HV Neutral Bushing", "Material"),
	("Transformer Oil", "Material"),
	("Gaskets", "Material"),
	("Hardware", "Material"),
	("CT", "Material"),
	("Crimping Sockets", "Material"),
	("Fiberglass Insulation", "Material"),
	("Valves", "Material"),
	("Marshalling Box", "Material"),
	("RTCC", "Material"),
	("COPS", "Material"),
	("Sundry", "Overhead"),
	("Transport of Raw Material", "Overhead"),
	("Cable Tray & Wiring", "Material"),
	("Connectors", "Material"),
	("Instruments", "Material"),
	("Fans", "Material"),
	("Services", "Service"),
	("Testing", "Service"),
	("FG Cylinder", "Material"),
	("Packing", "Material"),
	("Other / Unclassified", "Overhead"),
]

# --------------------------------------------------------------------------
# Operation heads
# --------------------------------------------------------------------------

# One head classifies the operation for both estimate and actual reporting.
OPERATION_HEADS = [
	"Winding Labor",
	"Assembly Labor",
	"Machine Time",
	"Testing",
	"Subcontract",
	"Packing",
	"Other / Unclassified",
	"Insulation & Stamping",
	"Coil Winding",
	"Core & Coil Assembly",
	"Drying",
	"Tanking",
	"Testing",
	"Disassembly",
	"Packing",
	"Other / Unscheduled",
]

# The two custom fields shared by Operation / BOM Operation /
# Work Order Operation, in a fixed order so every caller can unpack a tuple.
OPERATION_HEAD_FIELD = "custom_operation_head"
OPERATION_BUDGET_RATE_FIELD = "custom_budget_rate"

OPERATION_HEAD_FIELDS = (
	OPERATION_HEAD_FIELD,
	OPERATION_BUDGET_RATE_FIELD,
)

# Hints only: operation name -> (legacy cost head, legacy schedule head).
# The first value migrates to the unified Operation Head. Applied when an
# Operation of that name exists AND the field on it is still blank. Sites
# without those Operations get nothing; this app never reaches into another
# app's code or fixtures. The budget rate is deliberately NOT hinted - a rate
# is a reviewed data migration (see ``api.operations.preview_head_backfill``).
OPERATION_HEAD_HINTS = {
	"Insulation Stamping": ("Machine Time", "Insulation & Stamping"),
	"Core Assembly": ("Assembly Labor", "Core & Coil Assembly"),
	"SPA 1 - Coil Winding,Ovening and Pressing": ("Winding Labor", "Coil Winding"),
	"SPA 2 - Coil Winding,Ovening and Pressing": ("Winding Labor", "Coil Winding"),
	"SPA 3 - Coil Winding,Ovening and Pressing": ("Winding Labor", "Coil Winding"),
	"Core & Coil Assembly(CCA)": ("Assembly Labor", "Core & Coil Assembly"),
	"Vacuum Drying": ("Machine Time", "Drying"),
	"Trial Tanking": ("Assembly Labor", "Tanking"),
	"CT Assembly": ("Assembly Labor", "Tanking"),
	"Oil Soaking - Tank": ("Machine Time", "Tanking"),
	"Pressing - Tank": ("Machine Time", "Tanking"),
	"Final Tanking": ("Assembly Labor", "Tanking"),
	"Final Testing": ("Testing", "Testing"),
	"Oil Leakage Test": ("Testing", "Testing"),
	"N\u2082 Filling & Leakage Test": ("Testing", "Testing"),
	"Disassembly": ("Assembly Labor", "Disassembly"),
	"Packaging": ("Packing", "Packing"),
}


def ensure_cost_heads():
	if not frappe.db.exists("DocType", "Cost Head"):
		return []
	created = []
	for index, (name, line_type) in enumerate(COST_HEADS, start=1):
		if frappe.db.exists("Cost Head", name):
			continue
		frappe.get_doc(
			{
				"doctype": "Cost Head",
				"cost_head_name": name,
				"line_type": line_type,
				"sort_order": index * 10,
			}
		).insert(ignore_permissions=True)
		created.append(name)
	if created:
		frappe.clear_cache(doctype="Cost Head")
	return created


def ensure_operation_heads():
	"""Create the unified operation head master. Missing rows only."""
	return _ensure_head_rows("Operation Head", "operation_head_name", OPERATION_HEADS)


def _ensure_head_rows(doctype, name_field, names):
	if not frappe.db.exists("DocType", doctype):
		return []
	created = []
	for index, name in enumerate(names, start=1):
		if frappe.db.exists(doctype, name):
			continue
		frappe.get_doc(
			{
				"doctype": doctype,
				name_field: name,
				"sort_order": index * 10,
			}
		).insert(ignore_permissions=True)
		created.append(name)
	if created:
		frappe.clear_cache(doctype=doctype)
	return created


def operation_head_fields_available():
	"""True once the custom head fields have been synced onto Operation."""
	meta = frappe.get_meta("Operation", cached=True)
	return any(meta.has_field(fieldname) for fieldname in OPERATION_HEAD_FIELDS)


def assign_operation_head_defaults():
	"""Backfill blank head fields on Operation from ``OPERATION_HEAD_HINTS``.

	Blank fields only: a head the site already chose is never replaced. Heads
	that do not exist as master rows are skipped rather than guessed.
	Returns the operation names that changed.
	"""
	if not operation_head_fields_available():
		return []

	meta = frappe.get_meta("Operation", cached=True)
	updated = []
	for operation, (cost_head, _schedule_head) in OPERATION_HEAD_HINTS.items():
		if not frappe.db.exists("Operation", operation):
			continue
		if cost_head and not frappe.db.exists("Operation Head", cost_head):
			cost_head = None

		changes = {}
		for fieldname, value in ((OPERATION_HEAD_FIELD, cost_head),):
			if not meta.has_field(fieldname) or not value:
				continue
			current = frappe.db.get_value("Operation", operation, fieldname)
			if not current:
				changes[fieldname] = value

		if changes:
			frappe.db.set_value("Operation", operation, changes, update_modified=False)
			updated.append(operation)

	if updated:
		frappe.clear_cache(doctype="Operation")
	return updated


def get_operation_defaults(operation):
	"""(operation head, budget rate) contributed by an Operation.

	Used whenever a Routing / BOM / Work Order row has a blank head or rate.
	Falls back to ``(None, None)`` for a missing Operation or before the
	custom fields have been migrated in.
	"""
	empty = (None, None)
	if not operation:
		return empty

	meta = frappe.get_meta("Operation", cached=True)
	if not any(meta.has_field(fieldname) for fieldname in OPERATION_HEAD_FIELDS):
		return empty

	try:
		doc = frappe.get_cached_doc("Operation", operation)
	except frappe.DoesNotExistError:
		# A row still links to an Operation that was renamed or deleted.
		return empty

	return tuple(doc.get(fieldname) for fieldname in OPERATION_HEAD_FIELDS)
