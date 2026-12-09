import "./domShim.js";
import assert from "node:assert/strict";
import { renderToString } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import i18n from "@/i18n/index.js";
import ProductionPlanForm from "@/pages/Production/projects/ProductionPlanForm";

const fields = ["project", "company", "posting_date", "po_items", "mr_items", "for_warehouse", "sub_assembly_items", "custom_note"].map((fieldname) => ({ fieldname }));
for (const language of ["en", "hi", "ar"]) {
  await i18n.changeLanguage(language);
  const html = renderToString(<I18nextProvider i18n={i18n}><ProductionPlanForm tabs={[{sections: [{fields}]}]} doc={{docstatus: 0, po_items: [{item_code: "FG-001", item_name: "Product", description: "<p>Detailed product</p>", planned_qty: 4, stock_uom: "Nos", planned_start_date: "2026-12-10 09:00:00"}], mr_items: [{}], sub_assembly_items: []}} errors={{custom_note: "Required"}} renderSection={(section) => <section><h2>{section.label}</h2>{section.action}{section.fields.map((field) => <span key={field.fieldname}>{field.fieldname}</span>)}</section>} renderMetadata={() => null} actions={[{label: "Save", onClick: () => {}}]} header={<span>PLAN-1</span>} onNext={() => {}} dirty={false} saving={false} t={i18n.t.bind(i18n)} /></I18nextProvider>);
  for (const text of ["PLAN-1", "FG-001", "Product", "Detailed product", "2026-12-10", "Nos", "Save", "mr_items", i18n.t("productionPlanForm.materialOptions"), i18n.t("productionPlanForm.subassemblies"), i18n.t("bomReview.needsAttention"), i18n.t("productionPlanForm.submitRequired")]) assert(html.includes(text), `${language}: ${text}`);
  assert(/<h3[^>]*>[\s\S]*?PLAN-1[\s\S]*?<\/h3>/.test(html), `${language}: plan ID must be in the products heading`);
  assert.equal(html.split("PLAN-1").length - 1, 1, `${language}: plan ID should appear once`);
  assert(!html.includes("posting_date") && !html.includes("po_items"), `${language}: repeated fields and editable product rows must not appear`);
  assert(!html.includes('aria-label="Production plan sections"'));
}
console.log("Production plan form render checks passed in EN/HI/AR");
