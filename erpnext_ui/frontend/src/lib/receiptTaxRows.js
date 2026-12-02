const referencesPreviousRow = (row) => row.charge_type === "On Previous Row Amount" || row.charge_type === "On Previous Row Total";

/** Reorder/delete while keeping each dependent row attached to the same source. */
function remapRows(rows, order) {
  const newIndex = new Map(order.map((oldIndex, index) => [oldIndex, index]));
  const result = [];
  for (const oldIndex of order) {
    const row = rows[oldIndex];
    if (!referencesPreviousRow(row) || row.row_id == null || row.row_id === "") {
      result.push(row);
      continue;
    }
    const reference = Number(row.row_id);
    if (!Number.isInteger(reference) || reference < 1 || reference > oldIndex) return null;
    const target = newIndex.get(reference - 1);
    if (target == null || target >= newIndex.get(oldIndex)) return null;
    result.push({ ...row, row_id: String(target + 1) });
  }
  return result;
}

export function moveReceiptTax(rows, from, to) {
  if (from < 0 || to < 0 || from >= rows.length || to >= rows.length) return null;
  const order = rows.map((_, index) => index);
  order.splice(to, 0, order.splice(from, 1)[0]);
  return remapRows(rows, order);
}

export function removeReceiptTax(rows, index) {
  if (index < 0 || index >= rows.length) return null;
  return remapRows(rows, rows.map((_, i) => i).filter((i) => i !== index));
}

export function hasInvalidReceiptTaxReference(rows) {
  return rows.some((row, index) => {
    if (!referencesPreviousRow(row)) return false;
    const reference = Number(row.row_id);
    return row.row_id == null || row.row_id === "" || !Number.isInteger(reference) || reference < 1 || reference > index;
  });
}
