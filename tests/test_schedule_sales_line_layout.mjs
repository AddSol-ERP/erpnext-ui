import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildLayoutTree } from "../erpnext_ui/frontend/src/components/GenericForm/buildLayout.js";
import { planningDocumentSections } from "../erpnext_ui/frontend/src/pages/Projects/planningDocumentLayout.js";

const meta = JSON.parse(readFileSync(new URL("../erpnext_ui/addsol_sales_costing/doctype/operation_schedule_plan/operation_schedule_plan.json", import.meta.url)));
const layout = planningDocumentSections(buildLayoutTree(meta.fields), true, (key) => key);
const fields = layout.main[0].fields.map((field) => field.fieldname);
assert.ok(fields.includes("sales_order_item"), "Sales Order line must appear in the planning context");
assert.deepEqual(fields.slice(0, 4), ["project", "sales_order", "customer", "sales_order_item"]);
assert.ok(!fields.includes("work_order"));
assert.equal(layout.main.slice(1).flatMap((section) => section.fields).filter((field) => field.fieldname === "sales_order_item").length, 0);
console.log("Operation plan sales line layout passed");
