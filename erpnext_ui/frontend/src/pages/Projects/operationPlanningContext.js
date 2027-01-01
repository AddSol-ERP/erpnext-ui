export function operationPlanningPath(project) {
  return `/projects/view/${encodeURIComponent(project)}/operation-planning`;
}

export function operationPlanningBreadcrumbs(t, project, projectName) {
  return [
    { label: t("common.home"), path: "/" },
    { label: t("projects.title"), path: "/projects" },
    { label: projectName || project, path: `/projects/view/${encodeURIComponent(project)}` },
  ];
}

export function scheduleAssignmentWithoutOperation(rows, assignments = []) {
  const heads = new Set(rows.map((row) => row.operation_head).filter(Boolean));
  return assignments.find((row) => row.operation_head && !heads.has(row.operation_head))?.operation_head;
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
    work_order: { ...company, project: doc.project, ...(doc.sales_order ? { sales_order: doc.sales_order } : {}) },
    quotation: { ...company, quotation_to: "Customer", ...(doc.customer ? { party_name: doc.customer } : {}) },
    sales_order: { ...company, ...project },
    predesign_cost: { ...customer, ...project },
  }[field];
}

export function scheduleRowFilters(field, table, doc) {
  const scope = table === "plan_resource_assignments" ? "Plan-Level" : "Operation-Level";
  return {
    approval_template: { enabled: 1 },
    before_start_template: { enabled: 1, approval_point: "Before Start" },
    after_work_template: { enabled: 1, approval_point: "After Work" },
    resource_type: { is_active: 1, assignment_scope: ["in", [scope, "Both"]] },
    employee: { status: "Active" },
    outsourced_team: { is_active: 1 },
    operation_head: table === "resource_assignments"
      ? { name: ["in", (doc.schedule_items || []).map((row) => row.operation_head).filter(Boolean)] }
      : undefined,
  }[field];
}

// Project links reuse the Sales route. The query survives reloads and distinguishes
// them from estimates opened independently in Sales.
export function sidebarPath({ pathname, search }) {
  return /^\/sales\/PreDesign(?:%20| )Cost(?:\/|$)/.test(pathname) && new URLSearchParams(search).get("project")
    ? "/projects" : pathname;
}

export function assignmentWarnings(doc) {
  const heads = new Set((doc.schedule_items || []).map((row) => row.operation_head).filter(Boolean));
  const seen = new Set();
  const incomplete = (row) => {
    const field = RESOURCE_FIELDS[row.resource_source];
    const key = JSON.stringify([row.operation_head, row.resource_type, row[field]]);
    if (seen.has(key)) return true;
    seen.add(key);
    return !row.resource_type || !field || !row[field] ||
      Object.values(RESOURCE_FIELDS).some((other) => other !== field && row[other]);
  };
  // Both tables are optional. Only scheduled heads can receive operation assignments.
  const warnings = [];
  if (!doc.plan_resource_assignments?.length || doc.plan_resource_assignments.some(incomplete)) {
    warnings.push("operationPlanning.planResources");
  }
  const rows = doc.resource_assignments || [];
  if ((heads.size && !rows.length) || rows.some((row) => incomplete(row) || !heads.has(row.operation_head))) {
    warnings.push("operationPlanning.operationResources");
  }
  return warnings;
}

// Routing rows can override the master. Keep the first occurrence because
// OperationSchedulePlan.validate permits each head only once.
export function routedSchedule(doc, operations, defaults, templatePoints = new Map()) {
  const previous = new Map((doc.schedule_items || []).map((row) => [row.operation_head, row]));
  const heads = new Set();
  const missing = new Set();
  const templates = new Map();
  for (const row of operations) {
    const head = row.custom_operation_head || defaults.get(row.operation);
    if (head) {
      heads.add(head);
      if (!templates.has(head)) templates.set(head, { legacy: new Set(), before: new Set(), after: new Set() });
      const legacy = row.custom_approval_template || "";
      templates.get(head).legacy.add(legacy);
      templates.get(head).before.add(row.custom_before_start_template || (templatePoints.get(legacy) === "Before Start" ? legacy : ""));
      templates.get(head).after.add(row.custom_after_work_template || (templatePoints.get(legacy) === "After Work" ? legacy : ""));
    }
    else missing.add(row.operation || "#" + row.idx);
  }
  return {
    missing: [...missing],
    conflictingRules: [...templates].filter(([, values]) => values.before.size > 1 || values.after.size > 1 || (!templatePoints.size && values.legacy.size > 1)).map(([head]) => head),
    schedule_items: [...heads].map((operation_head, index) => ({
      ...previous.get(operation_head), operation_head, idx: index + 1,
      approval_template: previous.get(operation_head)?.approval_template || (!templatePoints.size && templates.get(operation_head).legacy.size === 1 ? [...templates.get(operation_head).legacy][0] : ""),
      ...(templatePoints.size || [...templates.get(operation_head).before, ...templates.get(operation_head).after].some(Boolean) ? {
        before_start_template: previous.get(operation_head)?.before_start_template || (templates.get(operation_head).before.size === 1 ? [...templates.get(operation_head).before][0] : ""),
        after_work_template: previous.get(operation_head)?.after_work_template || (templates.get(operation_head).after.size === 1 ? [...templates.get(operation_head).after][0] : ""),
      } : {}),
    })),
    resource_assignments: (doc.resource_assignments || []).filter((row) => heads.has(row.operation_head)),
  };
}

// Selecting an empty or unmapped routing must not discard a manual schedule.
export function routingSelection(doc, operations, defaults, templatePoints) {
  const result = routedSchedule(doc, operations, defaults, templatePoints);
  if (result.schedule_items.length) return { ...result, hasMappedOperations: true };
  return { ...result, hasMappedOperations: false, schedule_items: doc.schedule_items || [], resource_assignments: doc.resource_assignments || [] };
}
