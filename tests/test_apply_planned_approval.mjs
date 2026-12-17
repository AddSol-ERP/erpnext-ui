import assert from "node:assert/strict";
import { applyPlannedApproval } from "../erpnext_ui/frontend/src/pages/Production/projects/applyPlannedApproval.js";

const doc = {
  operations: [{ name: "OP-1", operation: "Weld", custom_approval_stage: "Before Start", custom_approval_role: "Manager", custom_approval_reason: "Old" }, { name: "OP-2", operation: "Inspect" }],
  custom_approval_rules: [{ operation_row: "OP-1", approval_template: "Old" }, { operation_row: "OP-2", approval_template: "Other" }],
  custom_operation_plan_reviewed: 1,
};
const changed = applyPlannedApproval(doc, "OP-1", "CHP");
assert.deepEqual(changed.custom_approval_rules, [{ operation_row: "OP-2", approval_template: "Other" }, { operation: "Weld", operation_row: "OP-1", approval_template: "CHP" }]);
assert.equal(changed.operations[0].custom_approval_stage, null);
assert.equal(changed.custom_operation_plan_reviewed, 0);
assert.equal(doc.custom_approval_rules[0].approval_template, "Old");
assert.deepEqual(applyPlannedApproval(doc, "OP-1", "").custom_approval_rules, [{ operation_row: "OP-2", approval_template: "Other" }]);
assert.throws(() => applyPlannedApproval(doc, "missing", "CHP"));
assert.throws(() => applyPlannedApproval({ operations: [{ name: "1", operation: "Weld" }, { name: "2", operation: "Weld" }], custom_approval_rules: [{ operation: "Weld" }] }, "1", "CHP"), /ambiguous/);
const both = applyPlannedApproval(doc, "OP-1", { before_start_template: "Start", after_work_template: "End" });
assert.deepEqual(both.custom_approval_rules.filter((rule) => rule.operation_row === "OP-1").map((rule) => [rule.approval_point, rule.approval_template]), [["Before Start", "Start"], ["After Work", "End"]]);
const updatedOne = applyPlannedApproval({ ...doc, ...both }, "OP-1", { point: "Before Start", value: "New start" });
assert.deepEqual(updatedOne.custom_approval_rules.filter((rule) => rule.operation_row === "OP-1").map((rule) => rule.approval_template).sort(), ["End", "New start"]);
console.log("Planned approval replacement checks passed");
