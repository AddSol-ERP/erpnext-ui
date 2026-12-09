export function formatBomNumber(value, precision) {
  if (value === null || value === undefined || value === "") return "—";
  const number = Number(value);
  if (!Number.isFinite(number) || !Number.isInteger(precision) || precision < 0 || precision > 20) return "—";
  return number.toLocaleString(undefined, { minimumFractionDigits: precision, maximumFractionDigits: precision });
}

export function isBomMoneyField(field, fieldtype) {
  return fieldtype === "Currency" || /(^|_)(rate|amount|cost)$/.test(field || "") || field === "custom_rate_per_pricing_uom";
}

export function bomDisplayPrecision(field, fieldtype, configuredPrecision) {
  return isBomMoneyField(field, fieldtype) ? 2 : configuredPrecision;
}

// Formatting is presentation-only; never round the stored value on blur.
export function bomMoneyInputValue(value, focused) {
  if (value === "" || value == null || focused) return value ?? "";
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(2) : value;
}
