// Copyright (c) 2026, Addition Solutions and contributors
// For license information, please see license.txt
//
// PreDesign Cost Variance - four cost layers per Cost Head for one Project.
// The data comes from erpnext_ui.planning_api.predesign_queries; this
// file only owns filters and presentation (over-budget in red, saving in
// green).

frappe.query_reports["PreDesign Cost Variance"] = {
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
			reqd: 1,
		},
		{
			fieldname: "work_order",
			label: __("Work Order"),
			fieldtype: "Link",
			options: "Work Order",
			description: __("Narrows the BOM / PO / PI layers to one Work Order"),
			get_query: () => {
				const project = frappe.query_report.get_filter_value("project");
				return project ? { filters: { project: project } } : {};
			},
		},
		{
			fieldname: "cost_head",
			label: __("Cost Head"),
			fieldtype: "Link",
			options: "Cost Head",
		},
		{
			fieldname: "show_item_detail",
			label: __("Show Item Detail"),
			fieldtype: "Check",
			default: 0,
		},
		{
			fieldname: "include_landed_cost",
			label: __("Include Landed Cost"),
			fieldtype: "Check",
			default: 0,
		},
	],

	formatter(value, row, column, data, default_formatter) {
		value = default_formatter(value, row, column, data);
		if (!data) return value;

		if (["variance_committed", "variance_actual"].includes(column.fieldname)) {
			const raw = flt(data[column.fieldname]);
			// Positive variance = spent/committed above the PreDesign estimate.
			if (raw > 0) return `<span style="color:red">${value}</span>`;
			if (raw < 0) return `<span style="color:green">${value}</span>`;
		}
		if (column.fieldname === "allocation" && data.is_total === undefined) {
			if (data.allocation === "Unallocated") {
				return `<span style="color:red;font-weight:bold">${value}</span>`;
			}
			if (data.allocation === "Unallocated / Not in PreDesign") {
				return `<span style="color:orange;font-weight:bold">${value}</span>`;
			}
		}
		return value;
	},
};
