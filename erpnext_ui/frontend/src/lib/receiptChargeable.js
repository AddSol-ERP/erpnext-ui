/** The pricing snapshot records the quantity ERPNext actually used. */
export function receiptChargeable(row, calculated) {
  const source = calculated || row || {};
  let snapshot = null;
  try { snapshot = JSON.parse(source.custom_pricing_snapshot || "null"); } catch { /* No valid pricing snapshot. */ }
  const unit = source.custom_pricing_uom || snapshot?.pricing_uom;
  const quantity = snapshot?.chargeable_qty ?? source.custom_chargeable_qty;
  if (!unit || quantity == null || quantity === "" || !Number.isFinite(Number(quantity))) return null;
  return { quantity, unit };
}

/** Difference from the formula estimate, only when a comparable estimate exists. */
export function receiptChargeableVariance(row, calculated) {
  const source = calculated || row || {};
  let snapshot;
  try { snapshot = JSON.parse(source.custom_pricing_snapshot || "null"); } catch { return null; }
  const actual = snapshot?.chargeable_qty;
  const estimate = snapshot?.calculated_chargeable_qty;
  if (actual == null || actual === "" || estimate == null || estimate === "" ||
      !Number.isFinite(Number(actual)) || !Number.isFinite(Number(estimate))) return null;
  const difference = Number((Number(actual) - Number(estimate)).toFixed(6));
  if (!difference) return null;
  return { difference, percent: Number(estimate) > 0 ? difference / Number(estimate) * 100 : null };
}
