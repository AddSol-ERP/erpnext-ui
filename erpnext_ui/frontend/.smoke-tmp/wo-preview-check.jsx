import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import OperationsPreview from "../src/pages/Production/work-order/WorkOrderPreviewModal/OperationsPreview";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import ops from "../src/i18n/locales/en/ops.json";
await i18n.use(initReactI18next).init({
  lng: "en", resources: { en: { translation: ops } }, interpolation: { prefix: "{", suffix: "}" },
});
const order = { name: "WO-TEST", production_item: "FG", operations: [
  { name: "op1", operation: "Cut", sequence_id: 1, workstation: "Machine A", time_in_mins: 12, custom_preferred_start: "2026-12-30" },
  { name: "op2", operation: "Weld", sequence_id: 1, workstation: "Machine B", time_in_mins: 20 },
], custom_approval_rules: [{operation_row: "op2", approval_template: "Inspection"}] };
const html = renderToStaticMarkup(<OperationsPreview order={order} resources={[]} />);
for (const value of ["Cut","Weld","Machine A","Machine B","2026-12-30","Inspection"]) assert.ok(html.includes(value),value);
assert.equal(html.split("Step 1").length - 1, 2);
assert.doesNotMatch(html, /draggable|<input|<select|previewUpgrade/);
console.log("Pre-release read-only preview passed");
