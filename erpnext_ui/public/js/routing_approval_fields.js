/* Routing uses BOM Operation rows, but approval rules belong to Operation/BOM. */
frappe.ui.form.on("Routing", {
  setup(frm) {
    frm.set_query("custom_before_start_template", "operations", () => ({ filters: { enabled: 1, approval_point: "Before Start" } }));
    frm.set_query("custom_after_work_template", "operations", () => ({ filters: { enabled: 1, approval_point: "After Work" } }));
  },
  refresh(frm) {
    const grid = frm.fields_dict.operations?.grid;
    if (!grid) return;
    for (const field of ["custom_approval_stage", "custom_approval_role", "custom_approval_reason", "custom_approval_template"]) {
      if (frappe.meta.has_field("BOM Operation", field)) grid.update_docfield_property(field, "hidden", 1);
    }
    frm.refresh_field("operations");
  },
});
