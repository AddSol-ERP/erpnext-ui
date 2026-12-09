import "./domShim.js";
import assert from "node:assert/strict";
import { renderToString } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import i18n from "@/i18n/index.js";
import ChildTable from "@/components/ChildTable";

for (const language of ["en", "hi", "ar"]) {
  await i18n.changeLanguage(language);
  const html = renderToString(<I18nextProvider i18n={i18n}><ChildTable inlineBomFields bomAttachments title="Materials" compactFields={["item_code", "qty"]} columns={[{ field: "item_code", label: "Material", type: "text" }, { field: "qty", label: "Quantity", type: "number" }]} value={[{ item_code: "RAW-001", qty: 2 }]} /></I18nextProvider>);
  assert(html.includes("md:hidden") && html.includes("hidden md:block"));
  const mobile = html.split("md:hidden")[1].split("hidden md:block")[0];
  assert(mobile.includes("RAW-001") && mobile.includes("Quantity"));
  assert(mobile.includes('type="number"') && mobile.includes('aria-label="Quantity'));
  assert(mobile.includes(`aria-label="${i18n.t("common.edit")} ·`));
  assert(mobile.includes(i18n.t("attachments.open")));
  assert(html.includes("<table") && html.includes("<tbody"));
  const readOnly = renderToString(<I18nextProvider i18n={i18n}><ChildTable disabled title="Materials" columns={[{field: "item_code", label: "Material", type: "text"}]} value={[{item_code: "RAW-001"}]} /></I18nextProvider>).split("md:hidden")[1].split("hidden md:block")[0];
  assert(readOnly.includes(`aria-label="${i18n.t("common.view")} ·`) && !readOnly.includes("lucide-trash"));
}
console.log("Mobile child-table rendering checks passed in EN/HI/AR");
