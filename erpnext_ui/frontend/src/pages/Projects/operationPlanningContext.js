export function operationPlanningPath(project) {
  return `/projects/view/${encodeURIComponent(project)}/operation-planning`;
}

export function operationPlanningBreadcrumbs(t, project) {
  return [
    { label: t("common.home"), path: "/" },
    { label: t("projects.title"), path: "/projects" },
    { label: project, path: `/projects/view/${encodeURIComponent(project)}` },
    { label: t("operationPlanning.title"), path: operationPlanningPath(project) },
  ];
}

export function scheduleWizard(layout, t) {
  const sections = layout.flatMap((tab) => tab.sections);
  const groups = [
    ["context", ["planning_context", "commercial_references"]],
    ["schedule", ["schedule_section"]],
    ["planResources", ["plan_resources_section"]],
    ["operationResources", ["resources_section"]],
    ["review", ["amendment_section"]],
  ];
  return groups.map(([id, fields]) => ({
    id,
    label: t(`operationPlanning.${id}`),
    sections: sections.filter((section) => fields.includes(section.fieldname)),
  }));
}

export const RESOURCE_FIELDS = {
  Employee: "employee",
  Workstation: "workstation",
  "Outsourced Team": "outsourced_team",
};

export function scheduleLinkFilters(field, doc) {
  const company = doc.company ? { company: doc.company } : {};
  const customer = doc.customer ? { customer: doc.customer } : {};
  const project = doc.project ? { project: doc.project } : {};
  return {
    work_order: { ...company, ...project, ...(doc.sales_order ? { sales_order: doc.sales_order } : {}) },
    quotation: { ...company, quotation_to: "Customer", ...(doc.customer ? { party_name: doc.customer } : {}) },
    sales_order: { ...company, ...customer, ...project },
    predesign_cost: { ...customer, ...project },
  }[field];
}

export function scheduleRowFilters(field, table, doc) {
  const scope = table === "plan_resource_assignments" ? "Plan-Level" : "Operation-Level";
  return {
    resource_type: { is_active: 1, assignment_scope: ["in", [scope, "Both"]] },
    employee: { status: "Active" },
    outsourced_team: { is_active: 1 },
    operation_head: table === "resource_assignments"
      ? { name: ["in", (doc.schedule_items || []).map((row) => row.operation_head).filter(Boolean)] }
      : undefined,
  }[field];
}
