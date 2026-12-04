"""Request and verify a specific source serial for a cutting plan."""

import frappe
from frappe.utils import now_datetime, nowdate


@frappe.whitelist(allow_guest=False, methods=["POST"])
def request_source(plan_name):
	from frappe.model.workflow import get_workflow_name

	plan = frappe.get_doc("Cutting Plan", plan_name)
	plan.check_permission("write")
	frappe.has_permission("Material Request", "create", throw=True)
	frappe.has_permission("Material Request", "submit", throw=True)
	if get_workflow_name("Material Request"):
		frappe.throw("This site uses a Material Request workflow; use its approval process for the source transfer.")
	if not all(frappe.get_meta("Material Request").has_field(field) for field in ("custom_cutting_plan", "custom_cutting_serial", "custom_cutting_batch")):
		frappe.throw("Cutting request fields are missing. Migrate the NL custom app.")
	frappe.db.get_value("Cutting Plan", plan.name, "name", for_update=True)
	plan.reload()
	plan.check_permission("write")
	if frappe.db.exists("Material Request", {"custom_cutting_plan": plan.name, "docstatus": ["!=", 2]}):
		frappe.throw("An active source request already exists for this cutting plan.")
	if not plan.source_serial_no or not plan.cutting_warehouse:
		frappe.throw("Save a source serial and cutting warehouse on the plan first.")
	plan.validate()
	serial = frappe.get_doc("Serial No", plan.source_serial_no)
	serial.check_permission("read")
	item = frappe.get_doc("Item", serial.item_code)
	item.check_permission("read")
	if not item.is_stock_item or item.disabled or not item.has_serial_no or not item.stock_uom or not serial.warehouse:
		frappe.throw("Choose an available serial-numbered stock item.")
	if serial.warehouse == plan.cutting_warehouse:
		frappe.throw("The source is already in the cutting warehouse.")
	if item.has_batch_no and not serial.batch_no:
		frappe.throw("The source serial must have a batch number.")
	request = frappe.new_doc("Material Request")
	request.update({"material_request_type": "Material Transfer", "company": plan.company,
		"schedule_date": nowdate(), "custom_cutting_plan": plan.name,
		"custom_cutting_serial": serial.name, "custom_cutting_batch": serial.batch_no})
	request.append("items", {"item_code": item.name, "qty": 1, "uom": item.stock_uom,
		"stock_uom": item.stock_uom, "conversion_factor": 1, "schedule_date": nowdate(),
		"from_warehouse": serial.warehouse, "warehouse": plan.cutting_warehouse})
	request.insert()
	request.submit()
	return {"name": request.name}


@frappe.whitelist(allow_guest=False, methods=["POST"])
def acknowledge_source(plan_name, request_name):
	"""Record handover only after the linked request moved the serial to cutting."""
	plan = frappe.get_doc("Cutting Plan", plan_name)
	plan.check_permission("write")
	frappe.db.get_value("Cutting Plan", plan.name, "name", for_update=True)
	plan.reload()
	plan.check_permission("write")
	frappe.db.get_value("Material Request", request_name, "name", for_update=True)
	request = frappe.get_doc("Material Request", request_name)
	request.check_permission("read")
	if request.docstatus != 1 or request.get("custom_cutting_plan") != plan.name or request.get("custom_cutting_serial") != plan.source_serial_no:
		frappe.throw("Select the submitted source request for this cutting plan.")
	if float(request.per_ordered or 0) < 100:
		frappe.throw("Store must complete the source transfer before it can be received.")
	if not plan.cutting_warehouse:
		frappe.throw("The cutting warehouse is missing.")
	frappe.db.get_value("Serial No", plan.source_serial_no, "name", for_update=True)
	serial = frappe.get_doc("Serial No", plan.source_serial_no)
	serial.check_permission("read")
	if serial.warehouse != plan.cutting_warehouse:
		frappe.throw("The requested serial is not currently in the cutting warehouse.")
	if frappe.db.exists("Cutting Source Receipt", {"material_request": request.name}):
		frappe.throw("This source transfer has already been acknowledged.")
	receipt = frappe.new_doc("Cutting Source Receipt")
	receipt.update({"cutting_plan": plan.name, "material_request": request.name,
		"source_serial_no": serial.name, "warehouse": plan.cutting_warehouse,
		"received_by": frappe.session.user, "received_at": now_datetime()})
	receipt.flags.cutting_receipt_action = True
	receipt.insert(ignore_permissions=True)
	return {"name": receipt.name, "received_by": receipt.received_by, "received_at": receipt.received_at}


@frappe.whitelist(allow_guest=False)
def get_source_receipt(plan_name, request_name):
	"""Read the handover only through both linked document permissions."""
	plan = frappe.get_doc("Cutting Plan", plan_name)
	plan.check_permission("read")
	request = frappe.get_doc("Material Request", request_name)
	request.check_permission("read")
	if request.get("custom_cutting_plan") != plan.name:
		frappe.throw("The material request does not belong to this cutting plan.")
	return frappe.db.get_value("Cutting Source Receipt", {"material_request": request.name}, ["name", "received_by", "received_at"], as_dict=True)


def validate_source_transfer(doc, method=None):
	"""An issue against a cutting request must move its specific serial."""
	meta = frappe.get_meta("Material Request")
	if not meta.has_field("custom_cutting_plan"):
		return
	for row in doc.get("items") or []:
		if not row.get("material_request_item"):
			continue
		requested = frappe.db.get_value("Material Request Item", row.material_request_item,
			["parent", "item_code", "from_warehouse", "warehouse"], as_dict=True)
		if not requested:
			continue
		if not all(meta.has_field(field) for field in ("custom_cutting_serial", "custom_cutting_batch")):
			if frappe.db.get_value("Material Request", requested.parent, "custom_cutting_plan"):
				frappe.throw("Cutting request fields are missing. Migrate the NL custom app.")
			continue
		request = frappe.db.get_value("Material Request", requested.parent,
			["custom_cutting_plan", "custom_cutting_serial", "custom_cutting_batch"], as_dict=True)
		if not request or not request.custom_cutting_plan:
			continue
		if row.get("material_request") != requested.parent or row.item_code != requested.item_code or row.s_warehouse != requested.from_warehouse or row.t_warehouse != requested.warehouse:
			frappe.throw("The cutting source transfer must use the requested item and warehouses.")
		entries = frappe.get_all("Serial and Batch Entry", filters={"parent": row.serial_and_batch_bundle}, fields=["serial_no", "batch_no"]) if row.get("serial_and_batch_bundle") else []
		serials = {entry.serial_no for entry in entries if entry.serial_no} if entries else set((row.get("serial_no") or "").split())
		batches = {entry.batch_no for entry in entries if entry.batch_no} if entries else {row.get("batch_no")} - {None, ""}
		if not request.custom_cutting_serial or serials != {request.custom_cutting_serial}:
			frappe.throw("The cutting source transfer must move the requested serial number.")
		if request.custom_cutting_batch and batches != {request.custom_cutting_batch}:
			frappe.throw("The cutting source transfer must move the requested batch.")
