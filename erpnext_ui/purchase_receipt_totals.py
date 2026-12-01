"""Calculate a receipt preview using the same validation as a saved receipt."""
import frappe


@frappe.whitelist(allow_guest=False)
def preview(doc, name=None):
    """Require receipt create/write permission and roll back all preview writes."""
    data = frappe.parse_json(doc)
    data.pop("name", None)
    data.pop("flags", None)
    data["doctype"] = "Purchase Receipt"
    data["docstatus"] = 0
    if name:
        frappe.get_doc("Purchase Receipt", name).check_permission("write")
    else:
        frappe.has_permission("Purchase Receipt", ptype="create", throw=True)
    receipt = frappe.get_doc(data)
    if not name:
        receipt.check_permission("create")
    else:
        # Quality Inspections and other linked records validate against the
        # receipt name; preview an existing draft under its real identity.
        receipt.name = name
        receipt.load_doc_before_save()
    receipt._action = "save"
    frappe.db.savepoint("receipt_preview")
    try:
        receipt.run_method("before_validate")
        receipt.run_method("validate")
        return {
            "net_total": receipt.net_total,
            "total_taxes_and_charges": receipt.total_taxes_and_charges,
            "grand_total": receipt.grand_total,
            "base_grand_total": receipt.base_grand_total,
            "items": [{"rate": row.rate, "amount": row.amount,
                       "custom_chargeable_qty": row.get("custom_chargeable_qty"),
                       "custom_pricing_uom": row.get("custom_pricing_uom"),
                       "custom_pricing_snapshot": row.get("custom_pricing_snapshot")}
                      for row in receipt.items],
            "discount_amount": receipt.discount_amount,
            "rounded_total": receipt.rounded_total,
            "taxes": [row.as_dict() for row in receipt.taxes],
        }
    finally:
        frappe.db.rollback(save_point="receipt_preview")
