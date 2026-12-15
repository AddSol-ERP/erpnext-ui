const ALLOWED = new Set([
  "Project", "BOM", "UI BOM Template", "Production Plan", "Work Order", "Stock Entry",
  "Operation", "Routing", "UI Operation Approval Perspective", "UI Operation Approval Instruction", "UI Operation Approval Template",
  "Cutting Plan",
]);

export function isAllowedManufacturingDoctype(doctype) {
  return !doctype || ALLOWED.has(doctype);
}
