"""Whitelisted PreDesign Cost helpers (PREDESIGN_COST.md).

Three endpoints, all restricted to the report roles
(``predesign_queries.REPORT_ROLES``):

* ``get_predesign_variance`` - the data of the ``PreDesign Cost Variance``
  report for other desk pages/dialogs to reuse;
* ``import_from_excel`` - generic column-normalising table reader (CSV /
  Excel) used by the PreDesign Cost line import and the bulk Cost Head
  assignment;
* ``assign_cost_heads_from_csv`` - bulk ``Item.cost_head`` assignment with a
  dry-run mode: the dry run only validates and reports what would change.
"""

import csv
from pathlib import Path

import frappe
from frappe import _
from frappe.utils import cint
from frappe.utils.file_manager import get_file_path
from frappe.utils.xlsxutils import (
	read_xls_file_from_attached_file,
	read_xlsx_file_from_attached_file,
)

from erpnext_ui.planning_api.predesign_queries import (
	REPORT_ROLES,
	build_variance_message,
	get_variance_chart,
	get_variance_columns,
	get_variance_rows,
)

# Header spellings accepted for a Cost Head assignment sheet.
HEADER_ALIASES = {
	"item": "item_code",
	"item code": "item_code",
	"item_code": "item_code",
	"itemcode": "item_code",
	"cost head": "cost_head",
	"cost_head": "cost_head",
	"costhead": "cost_head",
}


def _check_report_access():
	"""Only the report roles may call these endpoints."""
	if frappe.session.user == "Administrator":
		return
	if not any(frappe.has_role(role) for role in REPORT_ROLES):
		frappe.throw(
			_("You need one of these roles to use this tool: {0}").format(", ".join(REPORT_ROLES)),
			frappe.PermissionError,
		)


@frappe.whitelist()
def get_predesign_variance(filters=None):
	"""Columns + rows of ``PreDesign Cost Variance`` for a JSON filter dict."""
	_check_report_access()
	filters = frappe.parse_json(filters) or {}
	rows = get_variance_rows(filters)
	return {
		"columns": get_variance_columns(bool(cint(filters.get("show_item_detail")))),
		"rows": rows,
		"message": build_variance_message(filters, rows),
		"chart": get_variance_chart(rows),
	}


@frappe.whitelist()
def import_from_excel(file_url):
	"""Read an uploaded CSV/Excel file as ``{columns, rows}`` (header row first).

	Cell values are normalised to strings with blank cells dropped, and the
	header is slugified (``"Cost Head" -> cost_head``) through
	``HEADER_ALIASES`` so both UI flows can trust the keys.

	The sheet is parsed with the stdlib (``csv``) and Frappe's own xlsx/xls
	readers: the app must not grow a spreadsheet dependency for two dialogs.
	"""
	_check_report_access()
	if not file_url:
		frappe.throw(_("Upload a file first."))

	matrix = _read_sheet(file_url)
	if not matrix:
		return {"columns": [], "rows": []}

	columns = [_normalise_header(cell) for cell in matrix[0]]

	rows = []
	for record in matrix[1:]:
		row = {}
		for key, value in zip(columns, record, strict=False):
			text = _cell_text(value)
			if text:
				row[key] = text
		if row:
			rows.append(row)

	return {"columns": columns, "rows": rows}


def _read_sheet(file_url):
	"""The sheet as a list of rows (header first) for .csv / .xlsx / .xls."""
	lower = file_url.lower().split("?")[0]
	if lower.endswith(".csv"):
		with open(_file_path(file_url), newline="", encoding="utf-8-sig") as handle:
			return [list(row) for row in csv.reader(handle)]
	if lower.endswith(".xlsx"):
		return read_xlsx_file_from_attached_file(filepath=_file_path(file_url), read_only=True) or []
	if lower.endswith(".xls"):
		return read_xls_file_from_attached_file(Path(_file_path(file_url)).read_bytes()) or []
	frappe.throw(_("Only .csv, .xlsx and .xls files are supported."))


def _cell_text(value):
	"""One cell as the trimmed string the rest of the flow expects."""
	if value is None:
		return ""
	if isinstance(value, float) and value.is_integer():
		# Excel stores an item code typed as a number as 1234.0.
		return str(int(value))
	return str(value).strip()


@frappe.whitelist()
def assign_cost_heads_from_csv(rows, dry_run=True):
	"""Validate (dry run) or apply ``Item.cost_head`` from parsed sheet rows.

	``rows`` is the list produced by ``import_from_excel`` (or an equivalent
	list of dicts with ``item_code`` / ``cost_head``). Validation errors are
	collected per row; an apply with errors refuses to write anything, so the
	sheet can be fixed and re-sent.
	"""
	_check_report_access()
	rows = frappe.parse_json(rows) or []
	dry_run = cint(frappe.parse_json(dry_run) if isinstance(dry_run, str) else dry_run)

	known_heads = set(frappe.get_all("Cost Head", pluck="name"))
	changes = []
	errors = []
	seen = set()
	already_set = 0

	for index, row in enumerate(rows, start=2):  # row 1 was the header
		item_code = (row.get("item_code") or "").strip()
		cost_head = (row.get("cost_head") or "").strip()
		if not item_code and not cost_head:
			continue
		if not item_code:
			errors.append({"row": index, "error": _("Item Code is blank.")})
			continue
		if not cost_head:
			errors.append({"row": index, "item_code": item_code, "error": _("Cost Head is blank.")})
			continue
		if item_code in seen:
			errors.append(
				{"row": index, "item_code": item_code, "error": _("Duplicate Item Code row.")}
			)
			continue
		seen.add(item_code)
		if cost_head not in known_heads:
			errors.append(
				{
					"row": index,
					"item_code": item_code,
					"error": _("Cost Head {0} does not exist.").format(cost_head),
				}
			)
			continue
		if not frappe.db.exists("Item", item_code):
			errors.append(
				{"row": index, "item_code": item_code, "error": _("Item does not exist.")}
			)
			continue

		previous = frappe.db.get_value("Item", item_code, "cost_head")
		if previous == cost_head:
			already_set += 1
			continue
		changes.append({"item_code": item_code, "cost_head": cost_head, "previous": previous})

	if dry_run or errors:
		return {
			"dry_run": True,
			"would_update": len(changes),
			"already_set": already_set,
			"changes": changes,
			"errors": errors,
		}

	frappe.has_permission("Item", "write", throw=True)
	for change in changes:
		# Master data edit: keep the audit trail of the documents alone.
		frappe.db.set_value(
			"Item", change["item_code"], "cost_head", change["cost_head"], update_modified=False
		)
	frappe.db.commit()

	return {
		"dry_run": False,
		"updated": len(changes),
		"already_set": already_set,
		"changes": changes,
		"errors": [],
	}


def _file_path(file_url):
	"""Absolute path of an uploaded private/public file (or throws)."""
	try:
		file_doc = frappe.get_doc("File", {"file_url": file_url})
	except frappe.DoesNotExistError:
		frappe.throw(_("File {0} was not found on the server.").format(file_url))

	path = file_doc.get_full_path()
	if path:
		return path

	# Fall back to the site-relative lookup used elsewhere in this app.
	relative = get_file_path(file_url.split("/")[-1])
	if not relative:
		frappe.throw(_("File not found on server."))
	return relative


def _normalise_header(header):
	slug = str(header).strip().lower().replace("-", " ").replace("_", " ")
	return HEADER_ALIASES.get(slug) or slug.replace(" ", "_")
