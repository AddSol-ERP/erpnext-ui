frappe.ui.form.on("Quotation", {
	refresh(frm) {
		frm.set_query("predesign_cost", () => ({
			filters: { docstatus: 1 },
			or_filters: [
				["PreDesign Cost", "quotation", "is", "not set"],
				["PreDesign Cost", "quotation", "=", frm.doc.name],
			],
		}));

		if (frm.doc.predesign_cost) {
			frm.add_custom_button(
				__("View PreDesign Cost"),
				() => frappe.set_route("Form", "PreDesign Cost", frm.doc.predesign_cost),
				__("View")
			);
		}
		if (frm.doc.custom_project) {
			frm.add_custom_button(
				__("PreDesign Variance"),
				() =>
					frappe.set_route("query-report", "PreDesign Cost Variance", {
						project: frm.doc.custom_project,
					}),
				__("Process")
			);
		}
	},
});
