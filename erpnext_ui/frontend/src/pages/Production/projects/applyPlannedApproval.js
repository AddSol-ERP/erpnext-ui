// Replace only the selected draft operation's requirements, preserving every
// other operation and using its stable child-row identity.
export function applyPlannedApproval(doc, operationName, template) {
  const operations = doc.operations || [];
  const index = operations.findIndex((row) => row.name === operationName);
  if (index < 0) throw new Error("The Work Order operation is no longer available.");
  const operation = operations[index];
  const rules = (doc.custom_approval_rules || []).filter((rule) => {
    if (rule.operation_row) return rule.operation_row !== operationName;
    if (rule.operation_row_index) return Number(rule.operation_row_index) !== index + 1;
    // An unscoped legacy rule can only be associated when the operation is unique.
    if (rule.operation === operation.operation) {
      if (operations.filter((row) => row.operation === operation.operation).length !== 1) {
        throw new Error("Save and resolve ambiguous approval rules before replacing this rule.");
      }
      return false;
    }
    return true;
  });
  if (template) rules.push({ operation: operation.operation, operation_row: operationName, approval_template: template });
  return {
    operations: operations.map((row, i) => i === index ? { ...row, custom_approval_stage: null, custom_approval_role: null, custom_approval_reason: null } : row),
    custom_approval_rules: rules,
    custom_operation_plan_reviewed: 0,
    custom_operation_plan_review_hash: null,
  };
}
