export function getReferenceItemRows(reference) {
  if (!reference || typeof reference !== "object") return [];
  const rows = Object.values(reference)
    .filter(Array.isArray)
    .flat()
    .filter((row) => row && typeof row === "object" && row.item_code);
  if (reference.item_code && !rows.some((row) => row.item_code === reference.item_code)) rows.unshift(reference);
  if (reference.doctype === "Job Card" && reference.production_item && !rows.some((row) => row.item_code === reference.production_item)) {
    rows.unshift({ item_code: reference.production_item, item_name: reference.item_name, batch_no: reference.batch_no, serial_no: reference.serial_no });
  }
  return rows;
}
