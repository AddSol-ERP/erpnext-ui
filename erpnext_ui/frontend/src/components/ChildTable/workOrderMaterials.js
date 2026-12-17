export function workOrderMaterials(data, query, page, pageSize) {
  const search = query.trim().toLocaleLowerCase();
  const matches = data.map((row, rowIndex) => ({ row, rowIndex })).filter(({ row }) => !search ||
    [row.item_code, row.item_name, row.description, row.source_warehouse, row.operation].some((value) => String(value || "").toLocaleLowerCase().includes(search)));
  const totalPages = Math.max(1, Math.ceil(matches.length / pageSize));
  const activePage = Math.max(1, Math.min(page, totalPages));
  return { matches, totalPages, activePage, rows: matches.slice((activePage - 1) * pageSize, activePage * pageSize) };
}

export function applyWorkOrderItemDefaults(row, initial, defaults, sourceWarehouse) {
  const result = { ...row };
  for (const field of ["item_name", "description", "stock_uom", "allow_alternative_item", "include_item_in_manufacturing", "source_warehouse"]) {
    if (row[field] === initial[field]) result[field] = field === "source_warehouse"
      ? (row[field] || sourceWarehouse || defaults[field] || "")
      : (defaults[field] ?? "");
  }
  return result;
}

export function workOrderItemAmount(row) {
  return (Number(row.required_qty) || 0) * (Number(row.rate) || 0);
}
