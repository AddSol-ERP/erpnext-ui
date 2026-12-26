"""Read-only display projections. Only traverse children of readable parents."""

import frappe
from frappe.utils import cint


def _records(dt, names, fields):
	names = set(filter(None, names))
	if not names or not frappe.has_permission(dt, "read"):
		return {}
	rows = frappe.get_list(
		dt, filters={"name": ["in", list(names)]}, fields=["name", *fields], limit_page_length=0
	)
	return {row.name: row for row in rows}


def _children(dt, names, fields):
	# Child names alone confer no permission. Check the parent list before returning any values.
	names = list(set(filter(None, names)))
	if not names:
		return {}
	rows = frappe.get_all(
		dt + " Item", filters={"name": ["in", names], "parenttype": dt}, fields=["name", "parent", *fields]
	)
	allowed = _records(dt, [r.parent for r in rows], [])
	return {r.name: r for r in rows if r.parent in allowed}


def _projects(rows):
	orders = _children(
		"Purchase Order",
		[r.get("purchase_order_item") or r.get("po_detail") for r in rows],
		["project", "material_request_item"],
	)
	# Added PO lines can lack both project and MR. Only infer from siblings
	# when a readable PO has a single unambiguous project.
	parents = _records(
		"Purchase Order",
		[r.get("purchase_order") for r in rows] + [o.parent for o in orders.values()],
		["project"],
	)
	missing = [name for name, parent in parents.items() if not parent.project]
	siblings = {}
	if missing:
		for item in frappe.get_all(
			"Purchase Order Item", filters={"parent": ["in", missing], "parenttype": "Purchase Order"},
			fields=["parent", "project", "material_request_item"],
		):
			siblings.setdefault(item.parent, []).append(item)
	items = [item for group in siblings.values() for item in group]
	requests = _children(
		"Material Request",
		[r.get("material_request_item") for r in [*rows, *orders.values(), *items]],
		["project"],
	)
	for name, group in siblings.items():
		ids = {item.project or requests.get(item.material_request_item, {}).get("project") for item in group}
		ids.discard(None)
		ids.discard("")
		if len(ids) == 1:
			parents[name].project = ids.pop()
	for row in rows:
		order = orders.get(row.get("purchase_order_item") or row.get("po_detail"), {})
		request = requests.get(row.get("material_request_item") or order.get("material_request_item"), {})
		parent = parents.get(row.get("purchase_order") or order.get("parent"), {})
		yield row.get("project") or parent.get("project") or order.get("project") or request.get("project")


@frappe.whitelist(allow_guest=False)
def receipt_projects(lines):
	"""Only return readable project titles through permitted PO and MR parents."""
	projects = list(_projects(frappe.parse_json(lines)))
	names = _records("Project", projects, ["project_name"])
	return [names[p].project_name if p in names else None for p in projects]


def queue_labels(requests):
	projects = _records("Project", [p for r in requests for p in r["projects"]], ["project_name"])
	orders = _records(
		"Work Order",
		[r.get(k) for r in requests for k in ("work_order", "custom_store_work_order")],
		["production_item", "project", "material_request_item"],
	)
	# Some orders point back to a particular request item, with no header link.
	transfers = [r["name"] for r in requests if r["material_request_type"] == "Material Transfer"]
	reverse = {}
	if transfers and frappe.has_permission("Work Order", "read"):
		for order in frappe.get_list(
			"Work Order",
			filters={"material_request": ["in", transfers], "docstatus": ["!=", 2]},
			fields=["name", "production_item", "project", "material_request", "material_request_item"],
			limit_page_length=0,
		):
			reverse.setdefault(order.material_request, []).append(order)
			orders[order.name] = order
	items = _records("Item", [o.production_item for o in orders.values()], ["item_name"])
	for request in requests:
		labels = []
		linked = list(reverse.get(request["name"], []))
		if request["name"] in transfers:
			linked.extend(
				orders[k]
				for k in (request.get("work_order"), request.get("custom_store_work_order"))
				if k in orders
			)
		for project in request["projects"] or [None]:
			label = projects[project].project_name if project in projects else project
			goods = []
			for order in linked:
				if order.material_request_item:
					if not any(
						i["name"] == order.material_request_item and (i["project"] or None) == project
						for i in request.get("items", [])
					):
						continue
				elif project and order.project != project and (order.project or len(request["projects"]) > 1):
					continue
				if order.production_item in items:
					goods.append(items[order.production_item].item_name)
			labels.append(" · ".join(filter(None, [label, *dict.fromkeys(goods)])))
		request["display_projects"] = ", ".join(filter(None, labels))


def _reference_lines(inspections):
	from collections import defaultdict

	grouped = defaultdict(list)
	for inspection in inspections:
		grouped[inspection.reference_type].append(inspection.reference_name)
	result = defaultdict(list)
	for dt, names in grouped.items():
		if dt not in (
			"Purchase Receipt",
			"Purchase Invoice",
			"Subcontracting Receipt",
			"Delivery Note",
			"Sales Invoice",
			"Stock Entry",
			"Job Card",
		):
			continue
		meta = frappe.get_meta(dt)
		parents = _records(dt, names, [f for f in ("project", "work_order") if meta.has_field(f)])
		if not parents:
			continue
		orders = _records("Work Order", [p.get("work_order") for p in parents.values()], ["project"])
		if dt == "Job Card":
			lines = [frappe._dict(parent=p.name) for p in parents.values()]
		else:
			child = meta.get_field("items").options
			fields = [
				"item_code",
				"project",
				"quality_inspection",
				"serial_no",
				"batch_no",
				"serial_and_batch_bundle",
				"purchase_order",
				"purchase_order_item",
				"material_request_item",
				"po_detail",
			]
			lines = frappe.get_all(
				child,
				filters={"parent": ["in", list(parents)], "parenttype": dt},
				fields=["name", "parent", *[f for f in fields if frappe.get_meta(child).has_field(f)]],
			)
		for line, project in zip(lines, _projects(lines), strict=True):
			parent = parents[line.parent]
			order = orders.get(parent.get("work_order"), {})
			line.project = project or parent.get("project") or order.get("project")
			result[dt, line.parent].append(line)
	return result


@frappe.whitelist(allow_guest=False)
def inspections(filters, or_filters=None, limit_start=0, limit_page_length=10):
	"""Filter readable inspections before paging, traversing only readable references and bundles."""
	criteria = {k: v for k, op, v in frappe.parse_json(filters) if op == "=" and isinstance(v, (str, int))}
	wanted = {k: criteria.pop(k, None) for k in ("project", "serial_no", "batch_no")}
	base = {
		k: v
		for k, v in criteria.items()
		if k in ("docstatus", "inspection_type", "reference_type", "status", "quality_inspection_template")
	}
	search = [
		[k, "like", v]
		for k, op, v in frappe.parse_json(or_filters or "[]")
		if k in ("name", "quality_inspection_template") and op == "like" and isinstance(v, str)
	]
	rows = frappe.get_list(
		"Quality Inspection",
		filters=base,
		or_filters=search,
		fields=[
			"name",
			"quality_inspection_template",
			"item_code",
			"reference_name",
			"reference_type",
			"status",
			"inspection_type",
			"report_date",
			"modified",
			"child_row_reference",
			"item_serial_no",
			"batch_no",
		],
		order_by="modified desc, name desc",
		limit_page_length=0,
	)
	refs = _reference_lines(rows)
	bundles = _records(
		"Serial and Batch Bundle",
		[line.get("serial_and_batch_bundle") for lines in refs.values() for line in lines],
		[],
	)
	entries = {}
	if bundles:
		for entry in frappe.get_all(
			"Serial and Batch Entry",
			filters={"parent": ["in", list(bundles)]},
			fields=["parent", "serial_no", "batch_no"],
		):
			entries.setdefault(entry.parent, []).append(entry)

	def matches(row):
		lines = [
			line
			for line in refs[row.reference_type, row.reference_name]
			if not line.get("item_code") or line.item_code == row.item_code
		]
		# Repeated item codes can belong to different projects. Never guess a sibling row.
		if row.child_row_reference:
			lines = [line for line in lines if line.name == row.child_row_reference]
		elif any(line.quality_inspection == row.name for line in lines):
			lines = [line for line in lines if line.quality_inspection == row.name]
		elif len(lines) != 1 or lines[0].quality_inspection:
			lines = []
		for line in lines or [frappe._dict()]:
			if wanted["project"] and wanted["project"] != line.project:
				continue
			for entry in entries.get(line.serial_and_batch_bundle) or [frappe._dict()]:
				serials = row.item_serial_no or entry.serial_no or line.serial_no or ""
				if wanted["serial_no"] and wanted["serial_no"] not in [
					s.strip() for s in serials.replace(",", "\n").splitlines()
				]:
					continue
				if not wanted["batch_no"] or wanted["batch_no"] == (
					row.batch_no or entry.batch_no or line.batch_no
				):
					return True
		return False

	found = [row for row in rows if matches(row)]
	start = max(0, cint(limit_start))
	return {"rows": found[start : start + min(100, max(1, cint(limit_page_length)))], "total": len(found)}
