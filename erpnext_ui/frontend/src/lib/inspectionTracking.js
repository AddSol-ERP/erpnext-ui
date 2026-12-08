/** Tracking identity is evaluated from most specific (serial) to item only. */
export function splitSerialNumbers(value) {
  if (Array.isArray(value)) return value.flatMap(splitSerialNumbers);
  return String(value || "").split(/[\n,]/).map((part) => part.trim()).filter(Boolean);
}

export function pendingReferenceRows(rows, inspections) {
  const serials = new Set();
  const batches = new Set();
  const items = new Set();
  for (const inspection of inspections || []) {
    const code = inspection.item_code;
    if (inspection.item_serial_no) serials.add(`${code}\0${inspection.item_serial_no}`);
    else if (inspection.batch_no) batches.add(`${code}\0${inspection.batch_no}`);
    else if (code) items.add(code);
  }
  return (rows || []).flatMap((row) => {
    const trackedSerials = [...new Set(splitSerialNumbers(row.serial_no))];
    if (trackedSerials.length) {
      const pending = trackedSerials.filter((serial) => !serials.has(`${row.item_code}\0${serial}`));
      return pending.length ? [{ ...row, serial_no: pending }] : [];
    }
    if (row.batch_no && batches.has(`${row.item_code}\0${row.batch_no}`)) return [];
    if (!row.batch_no && items.has(row.item_code)) return [];
    return [row];
  });
}

export function isReceiptRowInspected(row, inspections) {
  const serials = row.tracking_serials?.length ? row.tracking_serials : splitSerialNumbers(row.serial_no);
  if (serials.length) return serials.every((serial) => (inspections || []).some((inspection) => inspection.item_code === row.item_code && inspection.item_serial_no === serial));
  const batches = row.tracking_batches?.length ? row.tracking_batches : row.batch_no ? [row.batch_no] : [];
  if (batches.length) return batches.every((batch) => (inspections || []).some((inspection) => inspection.item_code === row.item_code && !inspection.item_serial_no && inspection.batch_no === batch));
  return (inspections || []).some((inspection) => inspection.item_code === row.item_code && !inspection.item_serial_no && !inspection.batch_no);
}

/** Preserve serial-to-batch relationships when one reference row has a bundle. */
export function expandReferenceTrackingRows(row, entries = []) {
  const relevant = entries.filter((entry) => !entry.item_code || entry.item_code === row.item_code);
  const groups = new Map();
  const assigned = new Set();
  for (const entry of relevant) {
    if (!entry.serial_no && !entry.batch_no) continue;
    const batch = entry.batch_no || row.batch_no || "";
    if (!groups.has(batch)) groups.set(batch, new Set());
    if (entry.serial_no) { groups.get(batch).add(entry.serial_no); assigned.add(entry.serial_no); }
  }
  for (const serial of splitSerialNumbers(row.serial_no)) {
    if (assigned.has(serial)) continue;
    const batch = row.batch_no || "";
    if (!groups.has(batch)) groups.set(batch, new Set());
    groups.get(batch).add(serial);
  }
  if (!groups.size) return [row];
  return [...groups].map(([batch_no, serials]) => ({ ...row, batch_no, serial_no: [...serials] }));
}

/** Preserve the current value only for read-only or non-incoming inspections. */
export function availableTrackingOptions(rows, { batch = "", serial = "", preserveCurrent = false } = {}) {
  const batches = [...new Set([...(rows || []).map((row) => row.batch_no), ...(preserveCurrent ? [batch] : [])].filter(Boolean))];
  const serials = [...new Set([...(rows || []).filter((row) => !batch || !row.batch_no || row.batch_no === batch).flatMap((row) => splitSerialNumbers(row.serial_no)), ...(preserveCurrent ? [serial] : [])].filter(Boolean))];
  return { batches, serials };
}
