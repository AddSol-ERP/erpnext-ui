// Stock quantities come from the pending-items endpoint. The sales equivalent
// is for display only. Rounding it must never change the submitted quantity.
export function productionQuantityText(line, quantity) {
  if (!line?.stock_uom || !(Number(quantity) > 0)) return "—";
  const stock = `${quantity} ${line.stock_uom}`;
  const factor = Number(line.conversion_factor);
  if (!line.uom || line.uom === line.stock_uom || !(factor > 0)) return stock;
  const sales = Number((Number(quantity) / factor).toPrecision(12));
  return `${stock} = ${sales} ${line.uom} × ${factor} ${line.stock_uom}/${line.uom}`;
}
