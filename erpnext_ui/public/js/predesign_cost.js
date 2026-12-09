// Copyright (c) 2026, Addition Solutions and contributors
// For license information, please see license.txt
//
// PreDesign Cost form: Excel/CSV line import plus navigation buttons.
// The import endpoint (api/predesign.py) only parses and normalises the
// sheet - the rows land in the local child table and the user saves.

frappe.ui.form.on("PreDesign Cost", {
	refresh(frm) {
		if (frm.doc.docstatus === 0) {
			frm.add_custom_button(__("Import Lines from Excel"), () => import_lines(frm), __("Tools"));
		}

		if (frm.doc.project) {
			frm.add_custom_button(
				__("PreDesign Variance"),
				() =>
					frappe.set_route("query-report", "PreDesign Cost Variance", {
						project: frm.doc.project,
					}),
				__("View")
			);
		}
		if (!frm.is_new()) {
			frm.add_custom_button(
				__("Operation Schedule Plan"),
				async () => {
					const existing = await frappe.db.get_value(
						"Operation Schedule Plan",
						{ predesign_cost: frm.doc.name },
						"name"
					);
					if (existing.message?.name) {
						frappe.set_route("Form", "Operation Schedule Plan", existing.message.name);
						return;
					}
					frappe.new_doc("Operation Schedule Plan", {
						customer: frm.doc.customer,
						project: frm.doc.project,
						quotation: frm.doc.quotation,
						sales_order: frm.doc.sales_order,
						predesign_cost: frm.doc.name,
					});
				},
				__("View")
			);
		}
	},
});

function import_lines(frm) {
	new frappe.ui.FileUploader({
		allow_multiple: false,
		file_type: ["CSV", "Excel"],
		on_success(file) {
			frappe
				.xcall("erpnext_ui.planning_api.predesign.import_from_excel", {
					file_url: file.file_url,
				})
				.then((result) => {
					const columns = (result && result.columns) || [];
					if (!columns.includes("cost_head")) {
						frappe.msgprint(
							__(
								"The sheet needs a cost_head column (a header such as 'Cost Head' also works). Found: {0}",
								[columns.join(", ") || __("none")]
							)
						);
						return;
					}

					const rows = ((result && result.rows) || []).filter((row) => row.cost_head);
					if (!rows.length) {
						frappe.msgprint(__("No usable rows found in the sheet."));
						return;
					}

					frappe.confirm(
						__(
							"Replace the {0} current line(s) with the {1} imported line(s)?",
							[(frm.doc.items || []).length, rows.length]
						),
						() => {
							frm.clear_table("items");
							rows.forEach((row) => {
								const child = frm.add_child("items");
								child.cost_head = row.cost_head;
								child.description = row.description || "";
								child.drawing_ref = row.drawing_ref || "";
								child.qty = row.qty !== undefined && row.qty !== "" ? flt(row.qty) : 1;
								child.uom = row.uom || "";
								child.base_price = flt(row.base_price);
							});
							frm.refresh_field("items");
							frm.dirty();
						}
					);
				});
		},
	});
}
