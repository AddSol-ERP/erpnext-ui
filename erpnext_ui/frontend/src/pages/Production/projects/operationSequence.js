// Whole numbers join a group. Half steps create a group between two others.
export function moveOperation(rows, head, target) {
  const groups = new Map();
  return rows.map(row => row.custom_operation_head === head ? { ...row, sequence_id: target } : row)
    .sort((a, b) => a.sequence_id - b.sequence_id)
    .map(row => {
      if (!groups.has(row.sequence_id)) groups.set(row.sequence_id, groups.size + 1);
      return { ...row, sequence_id: groups.get(row.sequence_id) };
    });
}
