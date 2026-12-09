// Copyright (c) 2026, Addition Solutions and contributors
// For license information, please see license.txt
//
// Operation Cost and Schedule - planned versus actual by Project and Operation Head.
// The data comes from erpnext_ui.planning_api.operation_queries;
// this file only owns filters and presentation.

frappe.query_reports["Operation Cost and Schedule"] = {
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
			description: __("Select a Project or a Work Order"),
		},
		{
			fieldname: "work_order",
			label: __("Work Order"),
			fieldtype: "Link",
			options: "Work Order",
			get_query: () => {
				const project = frappe.query_report.get_filter_value("project");
				return project ? { filters: { project: project } } : {};
			},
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
			__("Project Summary"),
			() =>
				frappe.set_route("query-report", "Operation Cost Schedule Summary", {
					company: frappe.query_report.get_filter_value("company"),
					project: frappe.query_report.get_filter_value("project"),
				}),
			__("View")
		);
	},

	formatter(value, row, column, data, default_formatter) {
		value = default_formatter(value, row, column, data);
		if (!data) return value;

		// Positive = over plan / late, which is the bad direction here.
		if (["hours_variance", "start_variance", "schedule_variance"].includes(column.fieldname)) {
			const raw = flt(data[column.fieldname]);
			if (raw > 0) return `<span style="color:red">${value}</span>`;
			if (raw < 0) return `<span style="color:green">${value}</span>`;
		}
		if (column.fieldname === "note" && data.note) {
			return `<span style="color:orange">${value}</span>`;
		}
		return value;
	},
};
