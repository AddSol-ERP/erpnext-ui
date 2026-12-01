import "./domShim.js";
import { renderToString } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import i18n from "@/i18n/index.js";
import ReceiptTaxes from "@/pages/Store/purchase-receipt/components/ReceiptTaxes.jsx";
let failures = 0;
const row = { name: "row-1", account_head: "GST", description: "GST", charge_type: "On Net Total", rate: 18, category: "Total", add_deduct_tax: "Add" };
for (const lang of ["en", "hi", "ar"]) {
  await i18n.changeLanguage(lang);
  const html = renderToString(<I18nextProvider i18n={i18n}><ReceiptTaxes doc={{ currency: "INR", taxes: [row], docstatus: 0 }} onChange={() => {}} onDiscountChange={() => {}} /></I18nextProvider>);
  if (/store\.receipt\.taxes\./.test(html) || !html.includes("button") || html.includes("GST")) { failures += 1; console.error(`receipt charges modal: render failed for ${lang}`); }
}
await i18n.changeLanguage("en");
const readOnly = renderToString(<I18nextProvider i18n={i18n}><ReceiptTaxes doc={{ currency: "INR", taxes: [row], docstatus: 1 }} onChange={() => {}} onDiscountChange={() => {}} /></I18nextProvider>);
if (readOnly.includes("Add / Edit Charges")) failures += 1;
if (failures) process.exit(1);
console.log("Receipt charges modal: three locales and submitted read-only rendering passed");
