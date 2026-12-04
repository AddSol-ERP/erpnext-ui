/** Discard a new row or restore an existing row when its editor is cancelled. */
export function cancelRowDraft(rows, index, snapshot) {
  if (snapshot?.isNew) return rows.filter((_, rowIndex) => rowIndex !== index);
  if (snapshot?.value) return rows.map((row, rowIndex) => rowIndex === index ? snapshot.value : row);
  return rows;
}
