frappe.ui.form.on("Sales Order", {
	refresh(frm) {
		if (frm.doc.predesign_cost) {
			frm.add_custom_button(
				__("View PreDesign Cost"),
				() => frappe.set_route("Form", "PreDesign Cost", frm.doc.predesign_cost),
				__("View")
			);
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
	},
});
