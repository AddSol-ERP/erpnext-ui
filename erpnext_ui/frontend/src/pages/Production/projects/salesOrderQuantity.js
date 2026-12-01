export function salesOrderStockQuantity(item) {
  if (!item) return null;
  const stockQty = item.stock_qty === null || item.stock_qty === undefined || item.stock_qty === "" ? NaN : Number(item.stock_qty);
  if (Number.isFinite(stockQty) && stockQty > 0) return stockQty;
  const qty = Number(item.qty);
  if (!Number.isFinite(qty) || qty <= 0) return null;
  const factor = Number(item.conversion_factor);
  if (Number.isFinite(factor) && factor > 0) return qty * factor;
  if (item.uom && item.stock_uom && item.uom === item.stock_uom) return qty;
  return null;
}

export function validSalesOrderQuantity(item, qty) {
  const ordered = salesOrderStockQuantity(item);
  const requested = Number(qty);
  return !!item?.row && !!item?.item_code && Number.isFinite(ordered) && ordered > 0 && Number.isFinite(requested) && requested > 0 && requested <= ordered;
}
