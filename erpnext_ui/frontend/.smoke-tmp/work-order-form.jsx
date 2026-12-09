import "./domShim.js";
import assert from "node:assert/strict";
import { renderToString } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import i18n from "@/i18n/index.js";
import WorkOrderForm from "@/pages/Production/work-order/WorkOrderForm";

const fields = ["project", "company", "production_item", "bom_no", "qty", "fg_warehouse", "required_items", "operations", "custom_approval_rules", "custom_note"].map((fieldname) => ({fieldname, label: fieldname}));
for (const lang of ["en", "hi", "ar"]) {
  await i18n.changeLanguage(lang);
  const html = renderToString(<I18nextProvider i18n={i18n}><WorkOrderForm tabs={[{sections: [{fields}]}]} doc={{operations: [{operation: "Cut"}]}} errors={{custom_note: "Required"}} renderSection={(section) => <section><h2>{section.label}</h2>{section.action}{section.fields.map((field, index) => <span key={index}>{field.fieldname}</span>)}</section>} renderMetadata={() => null} actions={[{label: "Save", onClick: () => {}}]} embedded header={<span>WO-1</span>} childMeta={{}} t={i18n.t.bind(i18n)} /></I18nextProvider>);
  for (const text of ["production_item", "bom_no", "qty", "fg_warehouse", "required_items", "WO-1", "Save", i18n.t("workOrderForm.additional"), i18n.t("bomReview.needsAttention")]) assert(html.includes(text), `${lang}: ${text}`);
  assert(!html.includes(">project<") && !html.includes(">company<"), `${lang}: embedded form should not repeat project and company`);
}
console.log("Work order form render checks passed in EN/HI/AR");
