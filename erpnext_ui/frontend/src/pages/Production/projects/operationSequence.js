export function operationKey(row) {
  if (row.orderIndex != null) return "row:" + row.orderIndex;
  return row.custom_operation_head ? "head:" + row.custom_operation_head : "operation:" + row.operation;
}

export function normalizeSequence(rows) {
  const groups = new Map();
  return rows.map(row => {
    if (!groups.has(row.sequence_id)) groups.set(row.sequence_id, groups.size + 1);
    return { ...row, sequence_id: groups.get(row.sequence_id) };
  });
}

// Whole numbers join a group. Half steps create a group between two others.
export function moveOperation(rows, key, target) {
  return normalizeSequence(rows.map(row => operationKey(row) === key ? { ...row, sequence_id: target } : row)
    .sort((a, b) => a.sequence_id - b.sequence_id));
}

// Older Frappe workers return just the planned rows and require the full list on save.
export function normalizeOperationPreview(message) {
  const rows = Array.isArray(message) ? message : message?.rows;
  if (!Array.isArray(rows) || !rows.length) return null;
  const canEditList = Array.isArray(message.catalog);
  return { rows, canEditList, catalog: canEditList ? [...rows, ...message.catalog] : [] };
}

// Keep a reference to the source index even for repeated operations and unsaved rows.
export function workOrderSteps(data, headOf) {
  return data.map((row, orderIndex) => ({
    orderIndex, operation: row.operation, custom_operation_head: headOf(row),
    sequence_id: Number(row.sequence_id) > 0 ? Number(row.sequence_id) : orderIndex + 1,
  })).sort((a, b) => a.sequence_id - b.sequence_id);
}

export function reorderWorkOrder(data, steps, rules) {
  const positions = new Map(steps.map((step, index) => [step.orderIndex + 1, index + 1]));
  return {
    rows: steps.map((step, index) => ({ ...data[step.orderIndex], sequence_id: step.sequence_id, idx: index + 1 })),
    rules: rules.map(rule => !rule.operation_row && positions.has(Number(rule.operation_row_index))
      ? { ...rule, operation_row_index: positions.get(Number(rule.operation_row_index)) } : rule),
  };
}
