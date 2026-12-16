export function planningDocumentSections(tabs, schedule, t) {
  const sections = tabs.flatMap((tab) => tab.sections);
  if (schedule) {
    const byName = new Map(sections.map((section) => [section.fieldname, section]));
    const context = byName.get("planning_context");
    const fields = context?.fields || [];
    const routing = sections.flatMap((section) => section.fields).find((field) => field.fieldname === "routing");
    const names = ["project", "sales_order", "sales_order_item", "customer"];
    const ordered = names.flatMap((name) => sections.flatMap((section) => section.fields).filter((field) => field.fieldname === name));
    const contextFields = [
      ...ordered,
      ...fields.filter((field) => !["company", "work_order"].includes(field.fieldname) && !names.includes(field.fieldname)),
      ...(routing && !fields.includes(routing) ? [routing] : []),
      ...(byName.get("")?.fields || []),
    ].map((field) => field.fieldname === "routing" ? { ...field, label: t("operationPlanning.operationRouting") } : field);
    const resourceNames = ["plan_resources_section", "resources_section"];
    return {
      main: [
        { ...context, fieldname: "planning_context", label: t("operationPlanning.context"), fields: contextFields },
        ...sections.filter((section) => section.fieldname && section !== context && !resourceNames.includes(section.fieldname))
          .map((section) => ({ ...section, fields: section.fields.filter((field) => !["routing", "sales_order", "sales_order_item", "quotation", "predesign_cost"].includes(field.fieldname)) })),
      ],
      resources: resourceNames.flatMap((name, index) => {
        const section = byName.get(name);
        const labelKey = index === 0 ? "operationPlanning.planResources" : "operationPlanning.operationResources";
        return section ? [{ ...section, labelKey, label: t(labelKey) }] : [];
      }),
    };
  }

  const totals = sections.find((section) => section.fieldname === "section_totals");
  const fields = sections.filter((section) => section !== totals).flatMap((section) => section.fields);
  return {
    main: [
      { fieldname: "header", label: t("sales.costAndSchedule.formTabs.header"), fields: fields.filter((field) => field.fieldtype !== "Table") },
      { fieldname: "details", label: t("sales.costAndSchedule.formTabs.costHeadList"), fields: fields.filter((field) => field.fieldtype === "Table").map((field) => field.fieldname === "items" ? { ...field, label: t("sales.costAndSchedule.formTabs.costHeadList") } : field) },
      ...(totals ? [{ ...totals, label: t("sales.costAndSchedule.formTabs.total"), fields: totals.fields.filter((field) => field.fieldtype !== "Column Break") }] : []),
    ],
    resources: [],
  };
}

// Preview the controller's material-only estimate while editing. Persisted
// totals and the site's rounding rules remain authoritative on save.
export function predesignPreview(doc) {
  const round = (value) => Math.round(Number((value * 100).toFixed(8))) / 100;
  const total = round((doc.items || []).reduce((sum, row) => sum + round((Number(row.qty) || 0) * (Number(row.base_price) || 0)), 0));
  const selling = Number(doc.selling_price) || 0;
  const margin = round(selling - total);
  return {
    total_cost: total.toFixed(2),
    margin_amount: margin.toFixed(2),
    margin_percent: (selling ? round(margin / selling * 100) : 0).toFixed(2),
  };
}
