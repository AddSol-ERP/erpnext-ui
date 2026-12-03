/** Do not offer a purchase inspection without a matching Item setting. */
export function requiresPurchaseInspection(itemInfo, itemCode) {
  return Boolean(itemCode) && itemInfo?.item_code === itemCode && Number(itemInfo.inspection_required_before_purchase) === 1;
}
