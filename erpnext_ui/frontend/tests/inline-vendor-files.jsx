import "../.smoke-tmp/domShim.js";
import assert from "node:assert/strict";
import { renderToString } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import i18n from "@/i18n/index.js";
import ChildTable from "@/components/ChildTable";

for (const language of ["en", "hi", "ar"]) {
  await i18n.changeLanguage(language);
  const html = renderToString(<I18nextProvider i18n={i18n}><ChildTable inlineVendorFiles title="Vendor files" columns={[{ field: "vendor_file", type: "attach", required: true }]} value={[{ vendor_file: "/private/files/vendor.pdf" }]} onChange={() => {}} /></I18nextProvider>);
  assert.match(html, /type="file"/);
  assert.match(html, /capture="environment"/);
  assert.match(html, /accept="image\/\*"/);
  assert.match(html, /vendor\.pdf/);
  assert.doesNotMatch(html, /data-modal=/);
  const readOnly = renderToString(<I18nextProvider i18n={i18n}><ChildTable inlineVendorFiles disabled title="Vendor files" value={[{ vendor_file: "/private/files/vendor.pdf" }]} /></I18nextProvider>);
  assert.doesNotMatch(readOnly, /type="file"/);
  assert.doesNotMatch(readOnly, /capture=/);
}
console.log("Vendor attachments render inline in EN/HI/AR");
