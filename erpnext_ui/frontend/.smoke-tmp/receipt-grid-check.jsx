import "./domShim.js";
import { renderToString } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { I18nextProvider } from "react-i18next";
import { HeaderProvider } from "@/context/HeaderContext";
import { RoleProvider } from "@/context/RoleContext";
import { ToastProvider } from "@/context/ToastContext";
import i18n from "@/i18n/index.js";
import PurchaseReceiptForm from "@/pages/Store/purchase-receipt/form/index.jsx";
let failures = 0;
for (const lang of ["en", "hi", "ar"]) {
  await i18n.changeLanguage(lang);
  const html = renderToString(<I18nextProvider i18n={i18n}><ToastProvider><HeaderProvider><RoleProvider><MemoryRouter initialEntries={["/store/purchase-receipt/new?po=PO-1"]}><Routes><Route path="/store/purchase-receipt/new" element={<PurchaseReceiptForm />} /></Routes></MemoryRouter></RoleProvider></HeaderProvider></ToastProvider></I18nextProvider>);
  if (!html.includes("<table") || !html.includes("<tfoot") || /store\.receipt\.taxes\./.test(html) || (lang === "en" && (!html.includes("Item / charge") || !html.includes("Receipt total") || html.includes("Item net total")))) {
    failures += 1;
    console.error(`receipt grid: render failed for ${lang}`);
  }
}
if (failures) process.exit(1);
console.log("Receipt grid: three locales, aligned total and no subtotal passed");
