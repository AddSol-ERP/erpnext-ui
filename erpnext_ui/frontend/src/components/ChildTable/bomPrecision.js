export function formatBomNumber(value, precision) {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(value);
  if (!Number.isFinite(number) || !Number.isInteger(precision) || precision < 0 || precision > 20) return "—";
  return number.toLocaleString(undefined, { minimumFractionDigits: precision, maximumFractionDigits: precision });
}
