"""Permission-checked Job Card material transfers for a Work Order."""

import frappe


@frappe.whitelist(allow_guest=False)
def job_card_transfers(work_order):
	order = frappe.get_doc("Work Order", work_order)
	order.check_permission("read")
	if not frappe.has_permission("Stock Entry", "read"):
		frappe.throw("You do not have permission to read Stock Entries.", frappe.PermissionError)
	meta = frappe.get_meta("Material Request")
	if not frappe.has_permission("Material Request", "read") or not frappe.has_permission("Job Card", "read") or not all(meta.has_field(field) for field in ("custom_store_work_order", "custom_store_job_card")):
		return {"available": False, "entries": []}
	if not order.wip_warehouse:
		return {"available": True, "entries": []}

	requests = {}
	for row in frappe.get_list("Material Request", filters={"custom_store_work_order": order.name,
		"material_request_type": "Material Transfer", "docstatus": 1}, fields=["name"], limit_page_length=0):
		request = frappe.get_doc("Material Request", row.name)
		if not frappe.has_permission("Material Request", "read", doc=request):
			continue
		card_name = request.get("custom_store_job_card")
		if not card_name or not frappe.has_permission("Job Card", "read", doc=card_name):
			continue
		card = frappe.get_doc("Job Card", card_name)
		if card.work_order != order.name or card.company != order.company or request.company != order.company:
			continue
		requests[request.name] = {"job_card": card_name, "items": {item.name: item.item_code for item in request.items}}
	if not requests:
		return {"available": True, "entries": []}

	candidates = frappe.get_all("Stock Entry Detail", filters={"parenttype": "Stock Entry", "material_request": ["in", list(requests)]}, pluck="parent", distinct=True, limit_page_length=0)
	if not candidates:
		return {"available": True, "entries": []}
	result = []
	for row in frappe.get_list("Stock Entry", filters={"name": ["in", candidates], "company": order.company,
		"purpose": "Material Transfer", "docstatus": ["!=", 2]}, fields=["name"], order_by="posting_date desc, creation desc", limit_page_length=0):
		entry = frappe.get_doc("Stock Entry", row.name)
		if not frappe.has_permission("Stock Entry", "read", doc=entry):
			continue
		items = []
		for item in entry.items:
			request = requests.get(item.get("material_request"))
			if not request or request["items"].get(item.get("material_request_item")) != item.item_code:
				continue
			warehouse = item.s_warehouse if entry.get("is_return") else item.t_warehouse
			if warehouse != order.wip_warehouse:
				continue
			items.append({"name": item.name, "item_code": item.item_code, "item_name": item.item_name,
				"qty": item.qty, "uom": item.uom, "transfer_qty": item.transfer_qty, "stock_uom": item.stock_uom,
				"s_warehouse": item.s_warehouse, "t_warehouse": item.t_warehouse,
				"serial_no": item.get("serial_no"), "batch_no": item.get("batch_no"),
				"serial_and_batch_bundle": item.get("serial_and_batch_bundle"),
				"material_request": item.material_request, "job_card": request["job_card"]})
		if items:
			result.append({"name": entry.name, "posting_date": entry.posting_date, "docstatus": entry.docstatus,
				"is_return": entry.get("is_return"), "items": items})
	return {"available": True, "entries": result}
