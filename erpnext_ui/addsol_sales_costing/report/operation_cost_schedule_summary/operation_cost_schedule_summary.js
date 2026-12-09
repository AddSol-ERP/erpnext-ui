// Copyright (c) 2026, Addition Solutions and contributors
// For license information, please see license.txt
//
// Operation Cost Schedule Summary - one row per Project. Aggregated from the
// detail report's rows, so it can never disagree with it.

frappe.query_reports["Operation Cost Schedule Summary"] = {
	filters: [
		{
			fieldname: "company",
			label: __("Company"),
			fieldtype: "Link",
			options: "Company",
			reqd: 1,
			default: frappe.defaults.get_user_default("Company"),
		},
		{
			fieldname: "project",
			label: __("Project"),
			fieldtype: "Link",
			options: "Project",
			description: __("Leave blank for every project of the company"),
		},
		{
			fieldname: "operation_head",
			label: __("Operation Head"),
			fieldtype: "Link",
			options: "Operation Head",
		},
	],

	onload(report) {
		report.page.add_inner_button(
			__("Detailed Report"),
			() =>
				frappe.set_route("query-report", "Operation Cost and Schedule", {
					company: frappe.query_report.get_filter_value("company"),
					project: frappe.query_report.get_filter_value("project"),
				}),
			__("View")
		);
	},

	formatter(value, row, column, data, default_formatter) {
		value = default_formatter(value, row, column, data);
		if (!data) return value;

		if (["hours_variance", "schedule_variance"].includes(column.fieldname)) {
			const raw = flt(data[column.fieldname]);
			if (raw > 0) return `<span style="color:red">${value}</span>`;
			if (raw < 0) return `<span style="color:green">${value}</span>`;
		}
		return value;
	},
};
