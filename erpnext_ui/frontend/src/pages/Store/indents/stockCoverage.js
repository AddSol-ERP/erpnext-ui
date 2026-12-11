export function stockCoverage(item, incoming = false) {
  if (incoming) return "incoming";
  if (item.warehouse_stock_qty == null) return "unknown";
  if (item.qc_serial || item.qc_batch) return "tracked";
  if (Number(item.warehouse_stock_qty) <= 0) return "none";
  return Number(item.warehouse_stock_qty) >= Number(item.outstanding_qty) ? "covered" : "partial";
}
