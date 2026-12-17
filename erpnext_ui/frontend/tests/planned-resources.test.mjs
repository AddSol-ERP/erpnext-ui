import test from "node:test";
import assert from "node:assert/strict";
import { planLevelResources, resourceText, resourcesForOperation } from "../src/pages/Production/projects/plannedResourceData.js";

test("planned resources stay grouped by plan and exact operation head", () => {
  const plan = { scope: "plan", resource_type: "Crew", resource: "Team A" };
  const cutting = { scope: "operation", operation_head: "Cutting", resource_type: "Workstation", resource: "Saw", planned_capacity: 3, capacity_unit: "Hours" };
  const welding = { scope: "operation", operation_head: "Welding", resource_type: "Employee", resource: "EMP-1" };
  assert.deepEqual(planLevelResources([plan, cutting, welding]), [plan]);
  assert.deepEqual(resourcesForOperation([plan, cutting, welding], "Cutting"), [cutting]);
  assert.deepEqual(resourcesForOperation([plan, cutting, welding], "Other"), []);
  assert.equal(resourceText(cutting), "Workstation · Saw · 3 Hours");
  assert.equal(resourceText({ resource_type: "Crew", planned_capacity: 0 }), "Crew");
});

test("older responses without scope still distinguish plan and operation resources", () => {
  const old = [{ resource_type: "Crew" }, { operation_head: "Welding", resource_type: "Welder" }];
  assert.deepEqual(planLevelResources(old), [old[0]]);
  assert.deepEqual(resourcesForOperation(old, "Welding"), [old[1]]);
});
