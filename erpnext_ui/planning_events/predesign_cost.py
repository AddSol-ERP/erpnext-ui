"""PreDesign Cost links, purchase Cost Head enforcement and conversion back-fill.

Three unrelated-but-adjacent jobs live here because they all revolve around
the PreDesign Cost document (see ``PREDESIGN_COST.md``):

1. ``sync_predesign_cost_link`` / ``clear_predesign_link`` - the one-to-one
   Quotation <-> PreDesign Cost link, kept on the Quotation hooks because the
   Quotation is the editable side (the link fields on PreDesign Cost are
   read-only and written with db-level updates on a submitted document).
2. ``enforce_cost_head_on_purchase`` - the optional submit gate for Material
   Request / Purchase Order / BOM (PreDesign Cost Settings).
3. ``link_after_conversion`` - the back-fill run by the Shree/Start button
   after it created the Project and Sales Order. It must never break that
   conversion, so every failure is logged instead of raised.
"""

import frappe
from frappe import _

from erpnext_ui.addsol_sales_costing.doctype.predesign_cost.predesign_cost import (
	get_predesign_settings,
)


# ---------------------------------------------------------------------------
# Quotation <-> PreDesign Cost link
# ---------------------------------------------------------------------------
def sync_predesign_cost_link(doc, event=None):
	"""Validate hook: keep ``Quotation.predesign_cost`` and the reverse link in step.

	The reverse link is a plain db write: PreDesign Cost is usually submitted
	by the time it is linked, so a document save would be rejected.
	"""
	if not frappe.get_meta("Quotation").has_field("predesign_cost"):
		return

	if doc.docstatus == 2:
		# Cancelled quotations are cleaned up by clear_predesign_link; a save
		# must not resurrect a link the cancel just dropped.
		return

	predesign_cost = doc.get("predesign_cost")

	if doc.docstatus == 1 and _is_submit_transition(doc):
		settings = get_predesign_settings()
		if settings.get("require_predesign_cost_on_quotation") and not predesign_cost:
			frappe.throw(
				_(
					"A PreDesign Cost must be linked to this Quotation before it can be submitted "
					"(PreDesign Cost Settings > Require PreDesign Cost On Quotation)."
				)
			)

	if predesign_cost:
		_link_predesign_cost(doc.name, predesign_cost)
	else:
		_unlink_predesign_cost(doc.name)


def clear_predesign_link(doc, event=None):
	"""on_cancel / on_trash: drop the reverse link the Quotation was holding.

	Runs before ``check_no_back_links_exist()``, which would otherwise refuse
	to cancel a Quotation a submitted PreDesign Cost still points at. The
	Quotation's own ``predesign_cost`` value is kept as history, so amending
	the Quotation re-establishes the pair automatically.
	"""
	if not frappe.get_meta("Quotation").has_field("predesign_cost"):
		return

	linked = frappe.db.get_value("PreDesign Cost", {"quotation": doc.name}, "name")
	if linked:
		frappe.db.set_value("PreDesign Cost", linked, "quotation", None, update_modified=False)
		_refresh_status(linked)


def _is_submit_transition(doc):
	"""True when this validate runs because the document is being submitted."""
	previous = doc.get_doc_before_save()
	return previous is None or previous.docstatus == 0


def _link_predesign_cost(quotation_name, predesign_cost_name):
	pdc = frappe.db.get_value(
		"PreDesign Cost",
		predesign_cost_name,
		["docstatus", "quotation", "project", "sales_order"],
		as_dict=True,
	)
	if not pdc:
		# Link validation on the Quotation normally catches this first.
		frappe.throw(_("PreDesign Cost {0} does not exist.").format(frappe.bold(predesign_cost_name)))

	if pdc.docstatus != 1:
		frappe.throw(
			_(
				"Only a submitted PreDesign Cost can be linked to a Quotation. "
				"{0} is still a draft - submit it first."
			).format(frappe.bold(predesign_cost_name))
		)

	if pdc.quotation and pdc.quotation != quotation_name:
		frappe.throw(
			_("PreDesign Cost {0} is already linked to Quotation {1}.").format(
				frappe.bold(predesign_cost_name), frappe.bold(pdc.quotation)
			)
		)

	if (pdc.project or pdc.sales_order) and pdc.quotation != quotation_name:
		frappe.throw(
			_(
				"PreDesign Cost {0} has already been converted to Project {1} / Sales Order {2} "
				"and cannot be linked to another Quotation."
			).format(
				frappe.bold(predesign_cost_name),
				frappe.bold(pdc.project or "-"),
				frappe.bold(pdc.sales_order or "-"),
			)
		)

	other = frappe.db.get_value(
		"PreDesign Cost",
		{"quotation": quotation_name, "name": ("!=", predesign_cost_name)},
		"name",
	)
	if other:
		frappe.throw(
			_("Quotation {0} already has PreDesign Cost {1} linked. Unlink it first.").format(
				frappe.bold(quotation_name), frappe.bold(other)
			)
		)

	if pdc.quotation != quotation_name:
		frappe.db.set_value(
			"PreDesign Cost", predesign_cost_name, "quotation", quotation_name, update_modified=False
		)
		# The status is derived from the links, and this write happens on a
		# submitted document that never runs validate again.
		_refresh_status(predesign_cost_name)


def _unlink_predesign_cost(quotation_name):
	linked = frappe.db.get_value("PreDesign Cost", {"quotation": quotation_name}, "name")
	if not linked:
		return
	frappe.db.set_value("PreDesign Cost", linked, "quotation", None, update_modified=False)
	_refresh_status(linked)


def _refresh_status(predesign_cost_name):
	"""Re-derive the read-only status after a link changed at db level."""
	values = frappe.db.get_value(
		"PreDesign Cost", predesign_cost_name, ["docstatus", "quotation", "project", "sales_order"]
	)
	if not values:
		return
	docstatus, quotation, project, sales_order = values

	if docstatus == 2:
		status = "Cancelled"
	elif project and sales_order:
		status = "Converted to Order"
	elif quotation:
		status = "Linked to Quotation"
	elif docstatus == 1:
		status = "Submitted"
	else:
		status = "Draft"

	if frappe.db.get_value("PreDesign Cost", predesign_cost_name, "status") != status:
		frappe.db.set_value(
			"PreDesign Cost", predesign_cost_name, "status", status, update_modified=False
		)


# ---------------------------------------------------------------------------
# Cost Head enforcement on purchase documents
# ---------------------------------------------------------------------------
def enforce_cost_head_on_purchase(doc, event=None):
	"""Submit gate: every item must resolve a Cost Head when the setting is on.

	Wired to Material Request / Purchase Order / BOM ``validate`` and only
	acts on the submit transition (docstatus 1), so drafts stay editable.
	"""
	settings = get_predesign_settings()
	if not settings.get("enforce_cost_head_on_purchase") or doc.docstatus != 1:
		return
	if not frappe.get_meta("Item").has_field("cost_head"):
		return

	missing = []
	for row in doc.get("items") or []:
		item_code = row.get("item_code")
		if not item_code or item_code in missing:
			continue
		if not frappe.get_cached_value("Item", item_code, "cost_head"):
			missing.append(item_code)

	if missing:
		frappe.throw(
			_(
				"{0} cannot be submitted: these items have no Cost Head assigned: {1}. "
				"Set Item > Cost Head (or use the bulk Cost Head assignment tool) and retry."
			).format(frappe.bold(doc.doctype), ", ".join(missing))
		)


# ---------------------------------------------------------------------------
# Back-fill after the Shree/Start conversion
# ---------------------------------------------------------------------------
def link_after_conversion(quotation_name, project_name, sales_order_name=None):
	"""Fill PreDesign Cost / Project / Sales Order links after Shree ran.

	Called by ``api.quotation_start.start()``. Idempotent (blank fields only,
	never overwrites) and failure-tolerant: a problem here is logged and
	commented, never raised, so the Project/Sales Order conversion can never
	be broken by this feature.
	"""
	try:
		_apply_conversion_links(quotation_name, project_name, sales_order_name)
	except Exception:
		frappe.log_error(
			title="PreDesign Cost link after conversion failed",
			message=frappe.get_traceback(),
		)


def _apply_conversion_links(quotation_name, project_name, sales_order_name):
	if not frappe.get_meta("Quotation").has_field("predesign_cost"):
		return

	predesign_cost = frappe.db.get_value("Quotation", quotation_name, "predesign_cost")
	if not predesign_cost:
		_note_missing_predesign(quotation_name, project_name)
		return
	if not frappe.db.exists("PreDesign Cost", predesign_cost):
		_note_missing_predesign(
			quotation_name, project_name, reason="has a PreDesign Cost link that no longer exists"
		)
		return

	pdc = frappe.db.get_value(
		"PreDesign Cost", predesign_cost, ["quotation", "project", "sales_order"], as_dict=True
	)
	if pdc.quotation and pdc.quotation != quotation_name:
		# The Quotation claims an estimate that belongs to another one - data
		# inconsistency: say so on the Project instead of guessing.
		_note_missing_predesign(
			quotation_name,
			project_name,
			reason=f"links a PreDesign Cost that belongs to Quotation {pdc.quotation}",
		)
		return

	sales_order_name = _resolve_sales_order(project_name, sales_order_name)

	pdc_values = {}
	if not pdc.project:
		pdc_values["project"] = project_name
	if sales_order_name and not pdc.sales_order:
		pdc_values["sales_order"] = sales_order_name

	if pdc_values:
		frappe.db.set_value(
			"PreDesign Cost", predesign_cost, pdc_values, update_modified=False
		)
	if (pdc.project or pdc_values.get("project")) and (
		pdc.sales_order or pdc_values.get("sales_order")
	):
		frappe.db.set_value(
			"PreDesign Cost", predesign_cost, "status", "Converted to Order", update_modified=False
		)

	if sales_order_name and frappe.get_meta("Sales Order").has_field("predesign_cost"):
		if not frappe.db.get_value("Sales Order", sales_order_name, "predesign_cost"):
			frappe.db.set_value(
				"Sales Order",
				sales_order_name,
				"predesign_cost",
				predesign_cost,
				update_modified=False,
			)

	if frappe.get_meta("Project").has_field("predesign_cost"):
		if not frappe.db.get_value("Project", project_name, "predesign_cost"):
			frappe.db.set_value(
				"Project", project_name, "predesign_cost", predesign_cost, update_modified=False
			)

	# A Operation Schedule Plan is a separate document. Keep its project/order links
	# aligned with this conversion, filling blanks only so user links survive.
	if frappe.db.exists("DocType", "Operation Schedule Plan"):
		try:
			for schedule in frappe.get_all(
				"Operation Schedule Plan",
				filters={"predesign_cost": predesign_cost},
				fields=["name", "project", "sales_order"],
			):
				values = {}
				if not schedule.project:
					values["project"] = project_name
				if sales_order_name and not schedule.sales_order:
					values["sales_order"] = sales_order_name
				if values:
					frappe.db.set_value("Operation Schedule Plan", schedule.name, values, update_modified=False)
		except Exception:
			frappe.log_error(frappe.get_traceback(), "Operation Schedule Plan conversion link failed")


def _resolve_sales_order(project_name, sales_order_name=None):
	"""The project's Sales Order; the fresh path already knows its own."""
	if sales_order_name:
		return sales_order_name
	return frappe.db.get_value(
		"Sales Order",
		{"project": project_name, "docstatus": ("<", 2)},
		"name",
		order_by="creation desc",
	)


def _note_missing_predesign(quotation_name, project_name, reason="has no linked PreDesign Cost"):
	"""Warning Comment on the Project; deduplicated so re-runs stay silent."""
	if not project_name or not frappe.db.exists("Project", project_name):
		return

	marker = "PreDesign layer"
	if frappe.db.exists(
		"Comment",
		{
			"reference_doctype": "Project",
			"reference_name": project_name,
			"content": ("like", f"%{marker}%"),
		},
	):
		return

	frappe.get_doc(
		{
			"doctype": "Comment",
			"comment_type": "Comment",
			"reference_doctype": "Project",
			"reference_name": project_name,
			"content": _(
				"Quotation {0} {1}, so this project has no PreDesign layer "
				"in the PreDesign Cost Variance report."
			).format(quotation_name, reason),
		}
	).insert(ignore_permissions=True)
