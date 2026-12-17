// Replace only the selected draft operation's requirements, preserving every
// other operation and using its stable child-row identity.
export function applyPlannedApproval(doc, operationName, template) {
  const operations = doc.operations || [];
  const index = operations.findIndex((row) => row.name === operationName);
  if (index < 0) throw new Error("The Work Order operation is no longer available.");
  const operation = operations[index];
  const point = typeof template === "object" ? template?.point : null;
  const rules = (doc.custom_approval_rules || []).filter((rule) => {
    if (rule.operation_row && rule.operation_row !== operationName) return true;
    if (!rule.operation_row && rule.operation_row_index && Number(rule.operation_row_index) !== index + 1) return true;
    // An unscoped legacy rule can only be associated when the operation is unique.
    if (!rule.operation_row && !rule.operation_row_index && rule.operation === operation.operation) {
      if (operations.filter((row) => row.operation === operation.operation).length !== 1) {
        throw new Error("Save and resolve ambiguous approval rules before replacing this rule.");
      }
    } else if (!rule.operation_row && !rule.operation_row_index) {
      return true;
    }
    return point ? rule.approval_point !== point : false;
  });
  const selections = point ? [{ name: template.value, point }] : typeof template === "string" ? [{ name: template }] : [
    { name: template?.before_start_template, point: "Before Start" },
    { name: template?.after_work_template, point: "After Work" },
    { name: template?.approval_template },
  ];
  for (const selection of selections) if (selection.name) rules.push({ operation: operation.operation, operation_row: operationName, approval_template: selection.name, ...(selection.point ? { approval_point: selection.point } : {}) });
  return {
    operations: operations.map((row, i) => i === index && !point ? { ...row, custom_approval_stage: null, custom_approval_role: null, custom_approval_reason: null } : row),
    custom_approval_rules: rules,
    custom_operation_plan_reviewed: 0,
    custom_operation_plan_review_hash: null,
  };
}
