// Copyright (c) 2026, Addition Solutions and contributors
// For license information, please see license.txt
//
// Items Without Cost Head - housekeeping list plus the bulk assignment tool:
// upload a sheet with item_code + cost_head columns, preview the dry run,
// then apply. Parsing/validation happens on the server (api/predesign.py).

frappe.query_reports["Items Without Cost Head"] = {
	filters: [
		{
			fieldname: "item_group",
			label: __("Item Group"),
			fieldtype: "Link",
			options: "Item Group",
			get_query: () => ({ filters: { is_group: 0 } }),
		},
		{
			fieldname: "item_code",
			label: __("Item Code Contains"),
			fieldtype: "Data",
		},
		{
			fieldname: "include_disabled",
			label: __("Include Disabled Items"),
			fieldtype: "Check",
			default: 0,
		},
	],

	onload(report) {
		report.page.add_inner_button(__("Bulk Assign Cost Heads"), () => open_bulk_dialog(report));
	},
};

function open_bulk_dialog(report) {
	let parsed_rows = null;

	const dialog = new frappe.ui.Dialog({
		title: __("Bulk Assign Cost Heads"),
		fields: [
			{
				fieldtype: "HTML",
				fieldname: "help",
				options: `
					<p>${__(
						"Upload a CSV/Excel sheet with a header row. Accepted columns: item_code (or Item / Item Code) and cost_head (or Cost Head). Nothing is written until you press Apply after a successful dry run."
					)}</p>`,
			},
			{ fieldtype: "Button", fieldname: "upload", label: __("Upload Sheet"), btn_class: "btn-default" },
			{ fieldtype: "HTML", fieldname: "preview" },
		],
		primary_action_label: __("Apply"),
		primary_action() {
			if (!parsed_rows) {
				frappe.msgprint(__("Upload and review a sheet first."));
				return;
			}
			apply_rows();
		},
	});

	dialog.fields_dict.upload.$input.on("click", () => {
		new frappe.ui.FileUploader({
			allow_multiple: false,
			file_type: ["CSV", "Excel"],
			on_success(file) {
				preview_file(file.file_url);
			},
		});
	});

	function preview_file(file_url) {
		frappe
			.xcall("erpnext_ui.planning_api.predesign.import_from_excel", { file_url })
			.then((result) => {
				const columns = (result && result.columns) || [];
				if (!columns.includes("item_code") || !columns.includes("cost_head")) {
					frappe.msgprint(
						__(
							"The sheet needs item_code and cost_head columns (headers such as 'Item Code' and 'Cost Head' also work). Found: {0}",
							[columns.join(", ") || __("none")]
						)
					);
					return;
				}
				parsed_rows = (result && result.rows) || [];
				return dry_run();
			})
			.catch(() => (parsed_rows = null));
	}

	function dry_run() {
		return frappe
			.xcall("erpnext_ui.planning_api.predesign.assign_cost_heads_from_csv", {
				rows: parsed_rows,
				dry_run: 1,
			})
			.then((result) => render_preview(result));
	}

	function render_preview(result) {
		const errors = result.errors || [];
		const changes = result.changes || [];
		let html = `<p>${__(
			"{0} row(s) read, {1} would change, {2} already set, {3} error(s).",
			[parsed_rows.length, changes.length, result.already_set || 0, errors.length]
		)}</p>`;

		if (changes.length) {
			html += `<table class="table table-bordered table-sm"><thead><tr>
				<th>${__("Item")}</th><th>${__("Cost Head")}</th><th>${__("Current")}</th>
			</tr></thead><tbody>`;
			changes.slice(0, 10).forEach((change) => {
				html += `<tr><td>${frappe.utils.escape_html(change.item_code)}</td>
					<td>${frappe.utils.escape_html(change.cost_head)}</td>
					<td>${frappe.utils.escape_html(change.previous || "")}</td></tr>`;
			});
			html += "</tbody></table>";
			if (changes.length > 10) {
				html += `<p>${__("...and {0} more.", [changes.length - 10])}</p>`;
			}
		}

		if (errors.length) {
			html += `<p class="text-danger">${__("Errors (fix and re-upload; nothing is applied):")}</p><ul>`;
			errors.forEach((error) => {
				html += `<li>${__("Row {0}: {1}", [error.row, frappe.utils.escape_html(error.error)])}</li>`;
			});
			html += "</ul>";
		}

		dialog.fields_dict.preview.$html.html(html);
		dialog.set_primary_action_label(errors.length ? __("Apply (blocked by errors)") : __("Apply"));
	}

	function apply_rows() {
		return frappe
			.xcall("erpnext_ui.planning_api.predesign.assign_cost_heads_from_csv", {
				rows: parsed_rows,
				dry_run: 0,
			})
			.then((result) => {
				if (result.errors && result.errors.length) {
					render_preview(result);
					return;
				}
				dialog.hide();
				frappe.msgprint(__("{0} Item(s) updated with their Cost Head.", [result.updated]));
				report.refresh();
			});
	}

	dialog.show();
}
