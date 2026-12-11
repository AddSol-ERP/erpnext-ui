const importantMaterialFields = new Set([
  "item_code", "item_name", "description", "operation", "required_qty", "required_bom_qty", "quantity", "stock_uom", "uom", "source_warehouse", "warehouse", "from_warehouse", "schedule_date", "material_request_type", "transferred_qty", "consumed_qty", "actual_qty", "rate", "amount",
]);

export function splitMaterialEditorFields(columns, additionalImportant = []) {
  const important = [];
  const additional = [];
  for (const column of columns) {
    (column.required || importantMaterialFields.has(column.field) || additionalImportant.includes(column.field) ? important : additional).push(column);
  }
  return { important, additional };
}
