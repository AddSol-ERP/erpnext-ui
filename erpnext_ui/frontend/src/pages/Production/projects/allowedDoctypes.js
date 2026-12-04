const ALLOWED = new Set([
  "Project", "BOM", "UI BOM Template", "Production Plan", "Work Order", "Stock Entry",
  "Operation", "UI Operation Approval Perspective", "UI Operation Approval Instruction",
  "Cutting Plan",
]);

export function isAllowedManufacturingDoctype(doctype) {
  return !doctype || ALLOWED.has(doctype);
}
