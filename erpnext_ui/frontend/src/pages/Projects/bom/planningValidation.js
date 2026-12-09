export function validatePlanningProduct(doc, t) {
  const errors = {};
  if (!String(doc.item || "").trim()) errors.item = t("bomPlanning.productRequired");
  if (!Number.isFinite(Number(doc.quantity)) || Number(doc.quantity) <= 0) errors.quantity = t("bomPlanning.quantityPositive");
  return errors;
}

export function validatePlanningInspection(doc, t) {
  return Number(doc.inspection_required ?? doc.quality_inspection_required) === 1 && !String(doc.quality_inspection_template || "").trim()
    ? { quality_inspection_template: t("bomPlanning.inspectionTemplateRequired") }
    : {};
}
