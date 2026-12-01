/** A receipt has one supplier, company and accounting currency. */
export function receiptOrderCompatible(receipt, order) {
  if (["supplier", "company", "currency"].some((field) => receipt[field] && order[field] !== receipt[field])) return false;
  if (Number(receipt.is_subcontracted || 0) !== Number(order.is_subcontracted || 0)) return false;
  if ((receipt.supplier_warehouse || "") !== (order.supplier_warehouse || "")) return false;
  return true;
}
