export function belongsToOperation(rule, operation, operationIndex) {
  return operation.name && rule.operation_row ? rule.operation_row === operation.name :
    !rule.operation_row && rule.operation === operation.operation &&
    (rule.operation_row_index ? Number(rule.operation_row_index) === operationIndex : true);
}

export function selectOperationApproval(rules, operation, operationIndex, point, value) {
  const remaining = rules.filter((rule) => !belongsToOperation(rule, operation, operationIndex) || !rule.approval_template || rule.approval_point !== point);
  if (value) remaining.push({ operation: operation.operation, operation_row: operation.name || "", operation_row_index: operation.name ? 0 : operationIndex, approval_template: value, approval_point: point });
  return remaining;
}
