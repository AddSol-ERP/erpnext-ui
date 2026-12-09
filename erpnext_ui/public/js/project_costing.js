frappe.ui.form.on("Project", {
	refresh(frm) {
		if (frm.is_new()) return;
		const group = __("Costing");
		if (frm.doc.predesign_cost) {
			frm.add_custom_button(
				__("View PreDesign Cost"),
				() => frappe.set_route("Form", "PreDesign Cost", frm.doc.predesign_cost),
				group
			);
		}
		frm.add_custom_button(
			__("Operation Schedule Plans"),
			() => frappe.set_route("List", "Operation Schedule Plan", { project: frm.doc.name }),
			group
		);
		frm.add_custom_button(
			__("PreDesign Variance"),
			() =>
				frappe.set_route("query-report", "PreDesign Cost Variance", {
					project: frm.doc.name,
				}),
			group
		);
	},
});
