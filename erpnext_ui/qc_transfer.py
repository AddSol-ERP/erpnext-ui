"""Create a Store transfer request from an incoming Quality Inspection."""

import math

import frappe
from frappe import _
from frappe.utils import flt, nowdate


def _amount(value):
	try:
		number = float(value or 0)
	except (TypeError, ValueError):
		frappe.throw(_("Enter valid transfer quantities."))
	if not math.isfinite(number) or number < 0:
		frappe.throw(_("Transfer quantities must be zero or greater."))
	return number


def _warehouse(name, company=None):
	if not name:
		frappe.throw(_("Choose a warehouse."))
	warehouse = frappe.get_doc("Warehouse", name)
	warehouse.check_permission("read")
	if warehouse.is_group or warehouse.disabled:
		frappe.throw(_("Choose an active, non-group warehouse."))
	if company and warehouse.company != company:
		frappe.throw(_("All warehouses must belong to the same company."))
	return warehouse


def _inspection_project(quality):
	"""Use an explicit inspection project or its uniquely identified receipt row."""
	project = quality.get("project") or quality.get("custom_project")
	if project:
		return project
	if quality.get("reference_type") != "Purchase Receipt" or not quality.get("reference_name"):
		return ""
	filters = {"parent": quality.reference_name, "item_code": quality.item_code}
	if quality.get("child_row_reference"):
		filters["name"] = quality.child_row_reference
	rows = frappe.get_all("Purchase Receipt Item", filters=filters, fields=["project"], limit_page_length=2)
	return rows[0].project or "" if len(rows) == 1 else ""


def _request_status(name, serial=None):
	if not name:
		return "not_requested"
	request = frappe.get_doc("Material Request", name)
	if request.docstatus == 2:
		return "cancelled"
	if request.docstatus != 1:
		return "pending"
	items = request.get("items") or []
	if serial:
		items = [row for row in items if row.get("custom_qc_serial") == serial]
	if items and all(flt(row.get("ordered_qty")) + 0.000001 >= flt(row.get("stock_qty")) for row in items):
		return "transferred"
	if any(flt(row.get("ordered_qty")) > 0 for row in items):
		return "partial"
	return "pending"


def _linked_request(inspection, locked_name=None):
	name = locked_name if locked_name is not None else frappe.db.get_value("Quality Inspection", inspection, "custom_qc_transfer_request")
	if name:
		return name
	# Older versions stored the reverse link; retain access without changing records.
	if frappe.get_meta("Material Request").has_field("custom_qc_inspection"):
		rows = frappe.db.sql("select name from `tabMaterial Request` where custom_qc_inspection = %s order by (docstatus = 2), creation desc limit 1", (inspection,))
		return rows[0][0] if rows else ""
	return ""


def validate_inspection_link(doc, method=None):
	if not frappe.get_meta("Quality Inspection").has_field("custom_qc_transfer_request"):
		return
	previous = doc.get_doc_before_save()
	if (doc.get("custom_qc_transfer_request") or "") != ((previous.get("custom_qc_transfer_request") if previous else None) or ""):
		frappe.throw(_("The QC transfer request reference cannot be changed directly."))


@frappe.whitelist(allow_guest=False)
def get_transfer_request_status(inspection):
	quality = frappe.get_doc("Quality Inspection", inspection)
	quality.check_permission("read")
	if not frappe.get_meta("Quality Inspection").has_field("custom_qc_transfer_request"):
		frappe.throw(_("QC transfer fields are missing. Run the site migration before creating a request."))
	name = _linked_request(quality.name)
	if not name:
		return {"status": "not_requested", "request": ""}
	if not frappe.db.exists("Material Request", name):
		return {"status": "unavailable", "request": ""}
	if not frappe.has_permission("Material Request", "read", name):
		return {"status": "restricted", "request": ""}
	return {"status": _request_status(name, quality.get("item_serial_no") or None), "request": name}


@frappe.whitelist(allow_guest=False)
def get_request_inspection(request):
	frappe.get_doc("Material Request", request).check_permission("read")
	if not frappe.get_meta("Quality Inspection").has_field("custom_qc_transfer_request"):
		return {"inspection": ""}
	name = frappe.db.get_value("Quality Inspection", {"custom_qc_transfer_request": request}, "name")
	return {"inspection": name if name and frappe.has_permission("Quality Inspection", "read", name) else ""}


@frappe.whitelist(allow_guest=False)
def get_warehouse_defaults(source_warehouse):
	"""Return accessible company defaults for the selected QC warehouse."""
	source = _warehouse(source_warehouse)
	meta = frappe.get_meta("Company")
	result = {"company": source.company, "accepted_warehouse": "", "rejected_warehouse": ""}
	for key, field in (("accepted_warehouse", "custom_qc_accepted_warehouse"), ("rejected_warehouse", "custom_qc_rejected_warehouse")):
		if not meta.has_field(field):
			continue
		name = frappe.db.get_value("Company", source.company, field)
		if not name or name == source.name or not frappe.has_permission("Warehouse", "read", name):
			continue
		warehouse = frappe.db.get_value("Warehouse", name, ["company", "is_group", "disabled"], as_dict=True)
		if warehouse and warehouse.company == source.company and not warehouse.is_group and not warehouse.disabled:
			result[key] = name
	return result


@frappe.whitelist(allow_guest=False, methods=["POST"])
def create_transfer_request(
	inspection,
	source_warehouse,
	accepted_warehouse=None,
	rejected_warehouse=None,
	accepted_qty=0,
	rejected_qty=0,
):
	"""Create and submit one MR; normal MR permissions and workflows apply.

	No stock is moved here: the Store fulfils the request using ERPNext's
	Stock Entry mapper.
	"""
	from erpnext.stock.doctype.batch.batch import get_batch_qty
	from erpnext.stock.utils import get_stock_balance
	from frappe.model.workflow import get_workflow_name

	quality = frappe.get_doc("Quality Inspection", inspection)
	quality.check_permission("read")
	frappe.has_permission("Material Request", "create", throw=True)
	frappe.has_permission("Material Request", "submit", throw=True)
	if get_workflow_name("Material Request"):
		frappe.throw(
			_(
				"This site has a Material Request workflow. Create and approve the transfer through that workflow."
			)
		)
	if quality.docstatus != 1 or quality.inspection_type != "Incoming":
		frappe.throw(_("Submit the incoming Quality Inspection before requesting a stock transfer."))
	for doctype, field in (
		("Quality Inspection", "custom_qc_transfer_request"),
		("Material Request Item", "custom_qc_batch"),
		("Material Request Item", "custom_qc_serial"),
	):
		if not frappe.get_meta(doctype).has_field(field):
			frappe.throw(
				_("QC transfer fields are missing. Run the site migration before creating a request.")
			)
	locked = frappe.db.sql("select custom_qc_transfer_request from `tabQuality Inspection` where name = %s for update", (quality.name,))
	previous = _linked_request(quality.name, (locked[0][0] or "") if locked else None)
	if previous and (not frappe.db.exists("Material Request", previous) or _request_status(previous) != "cancelled"):
		frappe.throw(_("An active transfer request already exists for this inspection."))
	accepted = _amount(accepted_qty)
	rejected = _amount(rejected_qty)
	if accepted + rejected <= 0:
		frappe.throw(_("Enter an accepted or rejected quantity."))
	source = _warehouse(source_warehouse)
	if quality.get("company") and quality.company != source.company:
		frappe.throw(_("The QC warehouse must belong to the inspection's company."))
	if accepted and rejected and accepted_warehouse == rejected_warehouse:
		frappe.throw(_("Choose different warehouses for accepted and rejected stock."))
	if accepted:
		_warehouse(accepted_warehouse, source.company)
	if rejected:
		_warehouse(rejected_warehouse, source.company)
	if (accepted and accepted_warehouse == source.name) or (rejected and rejected_warehouse == source.name):
		frappe.throw(_("The destination must differ from the QC warehouse."))
	item = frappe.get_doc("Item", quality.item_code)
	item.check_permission("read")
	serial = quality.item_serial_no or ""
	batch = quality.batch_no or ""
	if item.has_serial_no:
		if not serial or accepted + rejected != 1 or (accepted and rejected):
			frappe.throw(_("A serial-numbered inspection must move its inspected serial as one unit."))
		serial_doc = frappe.get_doc("Serial No", serial)
		serial_doc.check_permission("read")
		if serial_doc.item_code != item.name or serial_doc.warehouse != source.name:
			frappe.throw(_("The inspected serial is not in the selected QC warehouse."))
		if not batch:
			batch = serial_doc.get("batch_no") or ""
	if item.has_batch_no:
		if not batch:
			frappe.throw(_("The inspection must identify the batch to be transferred."))
		batch_doc = frappe.get_doc("Batch", batch)
		batch_doc.check_permission("read")
		if batch_doc.item != item.name:
			frappe.throw(_("The inspected batch does not belong to this item."))
		available = flt(get_batch_qty(batch_no=batch, warehouse=source.name, item_code=item.name))
	else:
		available = flt(get_stock_balance(item.name, source.name))
	if accepted + rejected > available:
		frappe.throw(_("The requested quantity exceeds the stock available in the QC warehouse."))
	request = frappe.new_doc("Material Request")
	project = _inspection_project(quality)
	request.update(
		{
			"material_request_type": "Material Transfer",
			"company": source.company,
			"transaction_date": nowdate(),
			"schedule_date": nowdate(),
		}
	)
	for qty, destination in ((accepted, accepted_warehouse), (rejected, rejected_warehouse)):
		if qty:
			request.append(
				"items",
				{
					"item_code": item.name,
					"qty": qty,
					"uom": item.stock_uom,
					"stock_uom": item.stock_uom,
					"conversion_factor": 1,
					"schedule_date": nowdate(),
					"from_warehouse": source.name,
					"warehouse": destination,
					"custom_qc_batch": batch,
					"custom_qc_serial": serial,
					"project": project,
				},
			)
	request.insert()
	request.submit()
	frappe.db.set_value("Quality Inspection", quality.name, "custom_qc_transfer_request", request.name, update_modified=False)
	return {"name": request.name}



@frappe.whitelist(allow_guest=False)
def get_related_serial_inspections(inspection):
	quality = frappe.get_doc("Quality Inspection", inspection)
	quality.check_permission("read")
	if quality.docstatus != 1 or quality.inspection_type != "Incoming" or not quality.item_serial_no:
		return {"rows": []}
	rows = frappe.get_list("Quality Inspection", filters={"docstatus": 1, "inspection_type": "Incoming", "reference_type": quality.reference_type, "reference_name": quality.reference_name, "item_code": quality.item_code}, fields=["name", "item_serial_no", "batch_no", "status", "custom_qc_transfer_request"], limit_page_length=0)
	return {"rows": [row for row in rows if row.item_serial_no and (not row.custom_qc_transfer_request or (frappe.db.exists("Material Request", row.custom_qc_transfer_request) and _request_status(row.custom_qc_transfer_request) == "cancelled"))]}


@frappe.whitelist(allow_guest=False, methods=["POST"])
def create_bulk_transfer_request(inspections, source_warehouse, accepted_warehouse=None, rejected_warehouse=None):
	"""Create one request with one traceable line per inspected serial."""
	from frappe.model.workflow import get_workflow_name
	inspections = frappe.parse_json(inspections) if isinstance(inspections, str) else inspections
	if not isinstance(inspections, list) or not 2 <= len(inspections) <= 200 or any(not isinstance(name, str) or not name for name in inspections) or len(set(inspections)) != len(inspections):
		frappe.throw(_("Select between 2 and 200 distinct inspections."))
	frappe.has_permission("Material Request", "create", throw=True)
	frappe.has_permission("Material Request", "submit", throw=True)
	if get_workflow_name("Material Request"):
		frappe.throw(_("This site has a Material Request workflow. Create and approve the transfer through that workflow."))
	for doctype, field in (("Quality Inspection", "custom_qc_transfer_request"), ("Material Request Item", "custom_qc_batch"), ("Material Request Item", "custom_qc_serial")):
		if not frappe.get_meta(doctype).has_field(field):
			frappe.throw(_("QC transfer fields are missing. Run the site migration before creating a request."))
	source = _warehouse(source_warehouse)
	qualities = []
	seen = set()
	for name in sorted(inspections):
		locked = frappe.db.sql("select custom_qc_transfer_request from `tabQuality Inspection` where name = %s for update", (name,))
		quality = frappe.get_doc("Quality Inspection", name)
		quality.check_permission("read")
		previous = _linked_request(name, (locked[0][0] or "") if locked else None)
		if previous and (not frappe.db.exists("Material Request", previous) or _request_status(previous) != "cancelled"):
			frappe.throw(_("An active transfer request already exists for this inspection."))
		if quality.docstatus != 1 or quality.inspection_type != "Incoming" or not quality.item_serial_no or quality.status not in ("Accepted", "Rejected"):
			frappe.throw(_("Select submitted incoming serial inspections with an accepted or rejected result."))
		if quality.get("company") and quality.company != source.company:
			frappe.throw(_("The QC warehouse must belong to the inspection's company."))
		if quality.item_serial_no in seen:
			frappe.throw(_("Each serial number can only be requested once."))
		seen.add(quality.item_serial_no)
		item = frappe.get_doc("Item", quality.item_code)
		item.check_permission("read")
		serial = frappe.get_doc("Serial No", quality.item_serial_no)
		serial.check_permission("read")
		if not item.has_serial_no or serial.item_code != item.name or serial.warehouse != source.name:
			frappe.throw(_("The inspected serial is not in the selected QC warehouse."))
		batch = quality.batch_no or serial.get("batch_no") or ""
		if quality.batch_no and serial.get("batch_no") and quality.batch_no != serial.batch_no:
			frappe.throw(_("The inspected serial does not belong to the selected batch."))
		if item.has_batch_no:
			if not batch:
				frappe.throw(_("The inspection must identify the batch to be transferred."))
			batch_doc = frappe.get_doc("Batch", batch)
			batch_doc.check_permission("read")
			if batch_doc.item != item.name:
				frappe.throw(_("The inspected batch does not belong to this item."))
		qualities.append((quality, item, batch))
	first = qualities[0][0]
	if any((q.item_code, q.reference_type, q.reference_name) != (first.item_code, first.reference_type, first.reference_name) for q, _, _ in qualities):
		frappe.throw(_("Select inspections for the same item and reference."))
	for status, destination in (("Accepted", accepted_warehouse), ("Rejected", rejected_warehouse)):
		if any(q.status == status for q, _, _ in qualities):
			_warehouse(destination, source.company)
			if destination == source.name:
				frappe.throw(_("The destination must differ from the QC warehouse."))
	if accepted_warehouse and rejected_warehouse and accepted_warehouse == rejected_warehouse and len({q.status for q, _, _ in qualities}) > 1:
		frappe.throw(_("Choose different warehouses for accepted and rejected stock."))
	request = frappe.new_doc("Material Request")
	request.update({"material_request_type": "Material Transfer", "company": source.company, "transaction_date": nowdate(), "schedule_date": nowdate()})
	for quality, item, batch in qualities:
		request.append("items", {"item_code": item.name, "qty": 1, "uom": item.stock_uom, "stock_uom": item.stock_uom, "conversion_factor": 1, "schedule_date": nowdate(), "from_warehouse": source.name, "warehouse": accepted_warehouse if quality.status == "Accepted" else rejected_warehouse, "custom_qc_batch": batch, "custom_qc_serial": quality.item_serial_no, "project": _inspection_project(quality)})
	request.insert()
	request.submit()
	for quality, _, _ in qualities:
		frappe.db.set_value("Quality Inspection", quality.name, "custom_qc_transfer_request", request.name, update_modified=False)
	return {"name": request.name}


def validate_stock_entry(doc, method=None):
	"""Keep QC-linked transfers tied to their requested item and tracking."""
	legacy_link = frappe.get_meta("Material Request").has_field("custom_qc_inspection")
	if not all(
		frappe.get_meta("Material Request Item").has_field(field)
		for field in ("custom_qc_batch", "custom_qc_serial")
	):
		return
	qc_linked = False
	for row in doc.get("items") or []:
		if not row.get("material_request_item"):
			continue
		requested = frappe.db.get_value(
			"Material Request Item",
			row.material_request_item,
			["parent", "item_code", "from_warehouse", "warehouse", "custom_qc_batch", "custom_qc_serial"],
			as_dict=True,
		)
		if not requested:
			continue
		inspection_name = frappe.db.get_value("Quality Inspection", {"custom_qc_transfer_request": requested.parent, **({"item_serial_no": requested.custom_qc_serial} if requested.custom_qc_serial else {})}, "name") if frappe.get_meta("Quality Inspection").has_field("custom_qc_transfer_request") else None
		if not inspection_name and requested.custom_qc_serial and frappe.get_meta("Quality Inspection").has_field("custom_qc_transfer_request") and frappe.db.exists("Quality Inspection", {"custom_qc_transfer_request": requested.parent}):
			frappe.throw(_("The QC transfer must reference a submitted inspection for the requested item."))
		if not inspection_name and legacy_link:
			inspection_name = frappe.db.get_value("Material Request", requested.parent, "custom_qc_inspection")
		if not inspection_name and not (requested.custom_qc_batch or requested.custom_qc_serial):
			continue
		qc_linked = True
		inspection = frappe.db.get_value(
			"Quality Inspection",
			inspection_name,
			["item_code", "batch_no", "item_serial_no", "docstatus"],
			as_dict=True,
		) if inspection_name else None
		if inspection_name and (not inspection or inspection.docstatus != 1 or inspection.item_code != requested.item_code):
			frappe.throw(_("The QC transfer must reference a submitted inspection for the requested item."))
		if inspection_name:
			quality = frappe.get_doc("Quality Inspection", inspection_name)
			project = _inspection_project(quality)
			if project:
				row.project = project
			if quality.get("reference_type") == "Purchase Receipt" and quality.get("reference_name"):
				row.reference_purchase_receipt = quality.reference_name
		if inspection and (
			(inspection.batch_no and inspection.batch_no != requested.custom_qc_batch)
			or (inspection.item_serial_no and inspection.item_serial_no != requested.custom_qc_serial)
		):
			frappe.throw(_("The QC transfer tracking must match the inspected batch or serial."))
		if (
			row.get("material_request") != requested.parent
			or row.item_code != requested.item_code
			or row.s_warehouse != requested.from_warehouse
			or row.t_warehouse != requested.warehouse
		):
			frappe.throw(_("A QC transfer must use the requested item and warehouses."))
		if not requested.custom_qc_batch and not requested.custom_qc_serial:
			continue
		entries = []
		if row.get("serial_and_batch_bundle"):
			entries = frappe.get_all(
				"Serial and Batch Entry",
				filters={"parent": row.serial_and_batch_bundle},
				fields=["serial_no", "batch_no"],
			)
		serials = (
			{entry.serial_no for entry in entries if entry.serial_no}
			if entries
			else set((row.get("serial_no") or "").split())
		)
		batches = (
			{entry.batch_no for entry in entries if entry.batch_no}
			if entries
			else {row.get("batch_no")} - {None, ""}
		)
		if requested.custom_qc_serial and serials != {requested.custom_qc_serial}:
			frappe.throw(_("A QC transfer must move the inspected serial number."))
		if requested.custom_qc_batch and batches != {requested.custom_qc_batch}:
			frappe.throw(_("A QC transfer must move the inspected batch."))
	projects = {row.get("project") for row in doc.get("items") or []}
	if qc_linked and len(projects) == 1 and None not in projects and "" not in projects and not doc.get("project"):
		doc.project = next(iter(projects))
