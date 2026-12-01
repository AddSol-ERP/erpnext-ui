import assert from "node:assert/strict";
import { buildPlanningBomLayout } from "../src/pages/Projects/bom/layout";
import { validatePlanningInspection, validatePlanningProduct } from "../src/pages/Projects/bom/planningValidation";
import { inspectionFieldVisible } from "../src/pages/Projects/bom/visibility";

const t = (key) => key;
const fields = [
  { fieldname: "item", fieldtype: "Link", label: "Item", reqd: 1 },
  { fieldname: "quantity", fieldtype: "Float", label: "Quantity", reqd: 1 },
  { fieldname: "items", fieldtype: "Table", label: "Items" },
  { fieldname: "with_operations", fieldtype: "Check", label: "With Operations" },
  { fieldname: "inspection_required", fieldtype: "Check", label: "Quality Inspection Required" },
  { fieldname: "quality_inspection_template", fieldtype: "Link", label: "Quality Inspection Template" },
  { fieldname: "currency", fieldtype: "Link", label: "Currency" },
];
const layout = buildPlanningBomLayout(fields, t);
const names = (id) => layout.find((group) => group.id === id)?.sections.flatMap((section) => section.fields.map((field) => field.fieldname)) || [];
assert.ok(names("operations").includes("inspection_required"));
assert.ok(names("operations").includes("quality_inspection_template"));
assert.ok(!layout.flatMap((group) => group.sections.flatMap((section) => section.fields)).some((field) => field.fieldname === "currency"));
assert.equal(inspectionFieldVisible("quality_inspection_template", { inspection_required: 1 }), true);
assert.equal(inspectionFieldVisible("quality_inspection_template", { inspection_required: 0 }), false);
assert.deepEqual(validatePlanningInspection({ inspection_required: 0 }, t), {});
assert.ok(validatePlanningInspection({ inspection_required: 1 }, t).quality_inspection_template);
assert.deepEqual(validatePlanningInspection({ inspection_required: 1, quality_inspection_template: "QC-1" }, t), {});
assert.deepEqual(validatePlanningProduct({ item: "FG", quantity: 2 }, t), {});
for (const quantity of [0, "", "-1", "not a number"]) assert.ok(validatePlanningProduct({ item: "FG", quantity }, t).quantity);
assert.ok(validatePlanningProduct({ item: "", quantity: 1 }, t).item);
console.log("Planning BOM layout and product validation passed");
