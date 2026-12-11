import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildLayoutTree, buildSteps } from "../src/components/GenericForm/buildLayout.js";
import { scheduleLinkFilters, scheduleRowFilters, scheduleWizard } from "../src/pages/Projects/operationPlanningContext.js";

test("the four wizard stages use the schedule plan's actual DocType fields", () => {
  const schema = JSON.parse(readFileSync(new URL(
    "../../addsol_sales_costing/doctype/operation_schedule_plan/operation_schedule_plan.json",
    import.meta.url,
  )));
  const steps = buildSteps(scheduleWizard(buildLayoutTree(schema.fields), (key) => key));
  assert.deepEqual(steps.map((step) => step.id), ["context", "schedule", "planResources", "operationResources"]);
  assert.deepEqual(
    steps.slice(1).map((step) => step.fields.find((field) => field.fieldtype === "Table").fieldname),
    ["schedule_items", "plan_resource_assignments", "resource_assignments"],
  );
});

test("work order and operation assignment pickers follow the current document", () => {
  for (const project of ["PROJ-1", "PROJ-2"]) {
    assert.deepEqual(scheduleLinkFilters("work_order", {
      project, company: "Example Company", sales_order: "SO-1",
    }), { project, company: "Example Company" });
  }
  const doc = { schedule_items: [{ operation_head: "Assembly" }, { operation_head: "" }] };
  assert.deepEqual(scheduleRowFilters("operation_head", "resource_assignments", doc), {
    name: ["in", ["Assembly"]],
  });
  assert.equal(scheduleRowFilters("operation_head", "plan_resource_assignments", doc), undefined);
});
