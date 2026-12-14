import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import PlanningDocumentForm from "../src/pages/Projects/PlanningDocumentForm";
import { buildLayoutTree } from "../src/components/GenericForm/buildLayout";
import schema from "../../addsol_sales_costing/doctype/operation_schedule_plan/operation_schedule_plan.json";
import estimate from "../../addsol_sales_costing/doctype/predesign_cost/predesign_cost.json";
import commercial from "../src/i18n/locales/en/commercial.json";
import ops from "../src/i18n/locales/en/ops.json";
import translation from "../src/i18n/locales/en/translation.json";

// Run with SSR_MODAL_STUB=1 so the portal contents are included in the HTML.
const t = (key, params) => key.split(".").reduce((value, part) => value[part],
  { ...commercial, ...ops, ...translation }).replace("{count}", params?.count);
const render = (doc) => renderToStaticMarkup(
  <PlanningDocumentForm reviewing schedule tabs={buildLayoutTree(schema.fields)}
    doc={doc} errors={{}} renderSection={(section) => <div key={section.fieldname}>{section.action}</div>} t={t} />,
);
const row = { resource_type: "Planner", resource_source: "Employee", employee: "E1" };
const doc = { schedule_items: [{ operation_head: "Assembly" }] };
const empty = render(doc);
assert.equal(empty.match(/Review if needed/g)?.length, 2);
assert.equal(empty.match(/Assignments: 0/g)?.length, 2);
assert.equal(empty.match(/>Add</g)?.length, 2);
assert.match(empty, />Cancel</);
assert.match(empty, />Confirm and save</);
doc.plan_resource_assignments = [row];
doc.resource_assignments = [{ ...row, operation_head: "Assembly" }];
for (const docstatus of [0, 1]) {
  const html = render({ ...doc, docstatus });
  assert.equal(html.match(/• Added/g)?.length, 2);
  assert.equal(html.match(/Assignments: 1/g)?.length, 2);
}
doc.resource_assignments[0].employee = "";
assert.equal(render(doc).match(/Review if needed/g)?.length, 1);
doc.plan_resource_assignments = [];
assert.equal(render(doc).match(/Review if needed/g)?.length, 2);
console.log("Planning assignment review passed");

for (const form of [schema, estimate]) {
  const header = renderToStaticMarkup(
    <PlanningDocumentForm schedule={form === schema} tabs={buildLayoutTree(form.fields)}
      doc={{}} errors={{}} t={t}
      renderSection={(section) => <div key={section.fieldname}>{section.action}</div>} />,
  );
  assert.doesNotMatch(header, />Print<\/button>/, form.name);
}
