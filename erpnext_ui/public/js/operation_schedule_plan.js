frappe.ui.form.on("Operation Schedule Plan", {
	setup(frm) {
		frm.set_query("project", () => ({
			filters: {
				...(frm.doc.customer ? { customer: frm.doc.customer } : {}),
				...(frm.doc.company ? { company: frm.doc.company } : {}),
			},
		}));
		frm.set_query("quotation", () => {
			const filters = { quotation_to: "Customer" };
			if (frm.doc.customer) filters.party_name = frm.doc.customer;
			if (frm.doc.company) filters.company = frm.doc.company;
			if (frm.doc.project && frappe.get_meta("Quotation").has_field("custom_project")) {
				filters.custom_project = frm.doc.project;
			}
			return { filters };
		});
		frm.set_query("sales_order", () => ({
			filters: {
				...(frm.doc.customer ? { customer: frm.doc.customer } : {}),
				...(frm.doc.project ? { project: frm.doc.project } : {}),
				...(frm.doc.company ? { company: frm.doc.company } : {}),
			},
		}));
		frm.set_query("sales_order_item", () => ({
			query: "erpnext_ui.operation_planning.search_sales_order_items",
			filters: { sales_order: frm.doc.sales_order || "" },
		}));
		frm.set_query("approval_template", "schedule_items", () => ({ filters: { enabled: 1 } }));
		frm.set_query("before_start_template", "schedule_items", () => ({ filters: { enabled: 1, approval_point: "Before Start" } }));
		frm.set_query("after_work_template", "schedule_items", () => ({ filters: { enabled: 1, approval_point: "After Work" } }));
		frm.set_query("predesign_cost", () => ({
			filters: {
				...(frm.doc.customer ? { customer: frm.doc.customer } : {}),
				...(frm.doc.project ? { project: frm.doc.project } : {}),
			},
		}));
		frm.set_query("resource_type", "resource_assignments", () => ({
			filters: { is_active: 1, assignment_scope: ["in", ["Operation-Level", "Both"]] },
		}));
		frm.set_query("resource_type", "plan_resource_assignments", () => ({
			filters: { is_active: 1, assignment_scope: ["in", ["Plan-Level", "Both"]] },
		}));
		frm.set_query("employee", "resource_assignments", () => ({
			filters: { status: "Active" },
		}));
		frm.set_query("employee", "plan_resource_assignments", () => ({
			filters: { status: "Active" },
		}));
		frm.set_query("outsourced_team", "resource_assignments", () => ({
			filters: { is_active: 1 },
		}));
		frm.set_query("outsourced_team", "plan_resource_assignments", () => ({
			filters: { is_active: 1 },
		}));
	},
	customer(frm) {
		clear_plan_links(frm, ["project", "quotation", "sales_order", "predesign_cost"]);
	},
	project(frm) {
		clear_plan_links(frm, ["quotation", "sales_order", "predesign_cost"]);
	},
	company(frm) {
		clear_plan_links(frm, ["project", "quotation", "sales_order", "predesign_cost"]);
	},
	quotation(frm) {
		clear_plan_links(frm, ["predesign_cost"]);
	},
	sales_order(frm) {
		clear_plan_links(frm, ["predesign_cost", "sales_order_item"]);
		show_sales_line_quantity(frm);
	},
	sales_order_item(frm) {
		show_sales_line_quantity(frm);
	},
	refresh(frm) {
		frm.set_df_property("sales_order_item", "reqd", frm.is_new() ? 1 : 0);
		show_sales_line_quantity(frm);
		if (!frm.is_new() && frm.doc.docstatus !== 2 && !frm.doc.sales_order_item && frm.doc.sales_order && frappe.user.has_role("System Manager")) {
			frm.add_custom_button(__("Link Sales Order line"), () => {
				frappe.prompt([{ fieldname: "line", label: __("Sales Order Item"), fieldtype: "Link", options: "Sales Order Item", reqd: 1,
					get_query: () => ({ query: "erpnext_ui.operation_planning.search_sales_order_items", filters: { sales_order: frm.doc.sales_order } }) }],
					({ line }) => frappe.call({ method: "erpnext_ui.operation_planning.link_legacy_schedule_line", args: { name: frm.doc.name, sales_order_item: line }, freeze: true }).then(() => frm.reload_doc()),
					__("Link Sales Order line"), __("Link"));
			});
		}
		if (frm.doc.project) {
			frm.add_custom_button(
				__("Operation Cost and Schedule"),
				() => frappe.set_route("query-report", "Operation Cost and Schedule", {
					company: frm.doc.company,
					project: frm.doc.project,
				}),
				__("View")
			);
		}
	},
});


function clear_plan_links(frm, fields) {
	fields.forEach((field) => {
		if (frm.doc[field]) frm.set_value(field, "");
	});
}

function show_sales_line_quantity(frm) {
	const order = frm.doc.sales_order;
	const line = frm.doc.sales_order_item;
	frm.set_df_property("sales_order_item", "description", __("Select a Production Item from the Sales Order."));
	if (!order || !line) return;
	frappe.call({ method: "frappe.client.get", args: { doctype: "Sales Order", name: order } })
		.then(({ message }) => {
			if (frm.doc.sales_order !== order || frm.doc.sales_order_item !== line) return;
			const item = (message?.items || []).find((row) => row.name === line);
			if (!item) return;
			frm.set_df_property("sales_order_item", "description", __("Sales Order Quantity: {0} {1}", [frappe.utils.escape_html(String(item.qty ?? "")), frappe.utils.escape_html(item.uom || "")]));
		})
		.catch(() => {
			if (frm.doc.sales_order === order && frm.doc.sales_order_item === line) {
				frm.set_df_property("sales_order_item", "description", __("Unable to load the Sales Order quantity."));
			}
		});
}

frappe.ui.form.on("Operation Schedule Plan Resource", {
	resource_type: set_resource_type,
	outsourced_team: set_outsourced_team_defaults,
});
frappe.ui.form.on("Plan-Level Resource Assignment", {
	resource_type: set_resource_type,
	outsourced_team: set_outsourced_team_defaults,
});

function set_resource_type(_frm, cdt, cdn) {
	const row = locals[cdt][cdn];
	if (!row.resource_type) return;
	frappe.db.get_value("Resource Type", row.resource_type, ["resource_source", "default_capacity_unit", "is_active"])
		.then(({ message }) => {
			if (!message) return;
			if (!message.is_active) {
				frappe.msgprint(__("This Resource Type is inactive and cannot be assigned."));
				frappe.model.set_value(cdt, cdn, "resource_type", "");
				return;
			}
			const source_fields = {
				Employee: "employee",
				Workstation: "workstation",
				"Outsourced Team": "outsourced_team",
			};
			frappe.model.set_value(cdt, cdn, "resource_source", message.resource_source);
			for (const field of Object.values(source_fields)) {
				if (field !== source_fields[message.resource_source]) {
					frappe.model.set_value(cdt, cdn, field, "");
				}
			}
			if (!row.capacity_unit && message.default_capacity_unit) {
				frappe.model.set_value(cdt, cdn, "capacity_unit", message.default_capacity_unit);
			}
		});
}

function set_outsourced_team_defaults(_frm, cdt, cdn) {
	const row = locals[cdt][cdn];
	if (!row.outsourced_team) return;
	frappe.db.get_value("Outsourced Team", row.outsourced_team, ["default_capacity", "capacity_unit", "is_active"])
		.then(({ message }) => {
			if (!message) return;
			if (!message.is_active) {
				frappe.msgprint(__("This Outsourced Team is inactive and cannot be assigned."));
				frappe.model.set_value(cdt, cdn, "outsourced_team", "");
				return;
			}
			if (!row.planned_capacity) frappe.model.set_value(cdt, cdn, "planned_capacity", message.default_capacity || 0);
			if (!row.capacity_unit) frappe.model.set_value(cdt, cdn, "capacity_unit", message.capacity_unit || "");
		});
}
