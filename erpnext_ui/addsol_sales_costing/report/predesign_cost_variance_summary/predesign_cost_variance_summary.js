// Copyright (c) 2026, Addition Solutions and contributors
// For license information, please see license.txt
//
// PreDesign Cost Variance Summary - one row per Sales Order. Clicking a
// Project (or Sales Order row) drills into the PreDesign Cost Variance
// detail report for that Project.

frappe.query_reports["PreDesign Cost Variance Summary"] = {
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
			fieldname: "from_date",
			label: __("From SO Date"),
			fieldtype: "Date",
			default: frappe.datetime.add_months(frappe.datetime.get_today(), -6),
		},
		{
			fieldname: "to_date",
			label: __("To SO Date"),
			fieldtype: "Date",
			default: frappe.datetime.get_today(),
		},
		{
			fieldname: "customer",
			label: __("Customer"),
			fieldtype: "Link",
			options: "Customer",
		},
	],

	formatter(value, row, column, data, default_formatter) {
		value = default_formatter(value, row, column, data);
		if (!data || data.is_total) return value;

		if (["project", "sales_order"].includes(column.fieldname) && data.project) {
			return `<a href="#" class="predesign-variance-drill" data-project="${data.project}">${value}</a>`;
		}
		if (["variance_committed", "variance_actual"].includes(column.fieldname)) {
			const raw = flt(data[column.fieldname]);
			if (raw > 0) return `<span style="color:red">${value}</span>`;
			if (raw < 0) return `<span style="color:green">${value}</span>`;
		}
		return value;
	},

	onload(report) {
		$(report.page).off("click.predesign-drill").on("click.predesign-drill", ".predesign-variance-drill", (event) => {
			event.preventDefault();
			const project = $(event.currentTarget).data("project");
			if (project) {
				frappe.set_route("query-report", "PreDesign Cost Variance", { project: project });
			}
		});
	},
};
