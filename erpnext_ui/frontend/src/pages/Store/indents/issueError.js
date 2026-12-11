// Server validation messages can contain Frappe-generated HTML. Treat them as
// text and recognize valuation failures without interpreting arbitrary markup.
export function issueErrorDetails(error, items = []) {
  const raw = String(error?.message || error || "");
  const plain = raw.replace(/<br\s*\/?\s*>/gi, "\n").replace(/<\/?(?:li|ul|ol)\b[^>]*>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/\n{3,}/g, "\n\n").trim();
  if (/valuation\s+rate/i.test(plain) && /(?:required|not found|missing)/i.test(plain)) {
    const item = items.find((row) => row.item_code && plain.includes(row.item_code));
    return { type: "valuation", itemCode: item?.item_code || "", message: plain };
  }
  return { type: "other", itemCode: "", message: plain };
}
