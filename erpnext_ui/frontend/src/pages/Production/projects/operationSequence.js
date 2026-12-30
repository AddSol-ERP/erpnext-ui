export function operationKey(row) {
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
