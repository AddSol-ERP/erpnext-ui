// Copyright (c) 2026, Addition Solutions and contributors
// For license information, please see license.txt
//
// Operation Head Backfill: the dry run is the report body; this file only
// owns the "Apply" action. Nothing is written until the button is pressed,
// and the server refuses anyone who is not a System Manager.

frappe.query_reports["Operation Head Backfill"] = {
	filters: [],

	onload(report) {
		const is_system_manager =
			frappe.session.user === "Administrator" ||
			(frappe.user.roles || []).includes("System Manager");
		if (!is_system_manager) return;

		report.page.add_inner_button(
			__("Apply Backfill"),
			() => apply_backfill(report),
			__("Actions")
		);
	},

	formatter(value, row, column, data, default_formatter) {
		value = default_formatter(value, row, column, data);
		if (!data) return value;

		if (column.fieldname === "status" && data.locked) {
			return `<span style="color:orange">${value}</span>`;
		}
		if (column.fieldname === "status") {
			return `<span style="color:green">${value}</span>`;
		}
		return value;
	},
};

function apply_backfill(report) {
	frappe.confirm(
		__(
			"Fill the blank operation head fields listed above? Blank fields only - nothing already set is replaced, and submitted Work Orders are never touched."
		),
		() => {
			frappe
				.xcall("erpnext_ui.planning_api.operations.apply_head_backfill")
				.then((result) => {
					frappe.msgprint(
						__(
							"{0} field(s) updated. {1} field(s) on submitted Work Orders were left as is.",
							[
								(result && result.applied) || 0,
								(result && result.counts && result.counts.skipped_submitted_work_orders) || 0,
							]
						)
					);
					report.refresh();
				});
		}
	);
}
