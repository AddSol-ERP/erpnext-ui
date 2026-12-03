import "./domShim.js";
import { renderToString } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import i18n from "@/i18n/index.js";
import QcTransferDialog from "@/pages/Quality/entry/InspectionForm/QcTransferDialog.jsx";
let failures = 0;
for (const lang of ["en", "hi", "ar"]) {
  await i18n.changeLanguage(lang);
  const html = renderToString(<I18nextProvider i18n={i18n}><QcTransferDialog show inspection={{ name: "QI-1", item_code: "ITEM-1", batch_no: "BATCH-1" }} onClose={() => {}} onCreated={() => {}} /></I18nextProvider>);
  if (/quality\.qcTransfer\./.test(html) || !html.includes("ITEM-1") || !html.includes("BATCH-1") || !html.includes("data-modal")) {
    failures += 1;
    console.error(`QC transfer: render failed for ${lang}`);
  }
}
if (failures) process.exit(1);
console.log("QC transfer dialog: three locales and inspection identity passed");
