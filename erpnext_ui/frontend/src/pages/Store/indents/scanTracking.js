export function addRequestScan(item, previous, scan, allScans = []) {
  if (scan.item_code !== item.item_code) throw new Error("qr.itemMismatch");
  if (!scan.serial_no && !scan.batch_no) throw new Error("qr.trackingRequired");
  if (scan.serial_no && scan.warehouse !== item.warehouse) throw new Error("qr.warehouseMismatch");
  if ((item.qc_serial && item.qc_serial !== scan.serial_no) || (item.qc_batch && item.qc_batch !== scan.batch_no)) throw new Error("qr.requestTrackingMismatch");
  if (allScans.some(entry => entry.label_id === scan.label_id || (scan.serial_no && entry.serial_no === scan.serial_no))) throw new Error("qr.duplicate");
  if (previous.length && (previous[0].batch_no || "") !== (scan.batch_no || "")) throw new Error("qr.batchMismatch");
  const qty = Number(scan.qty);
  if (!(qty > 0) || !Number.isFinite(qty) || (scan.serial_no && qty !== 1)) throw new Error("qr.invalid");
  if (previous.reduce((sum, entry) => sum + Number(entry.qty), 0) + qty > Number(item.outstanding_qty) + 0.000001) throw new Error("qr.requestQuantityExceeded");
  return [...previous, scan];
}
