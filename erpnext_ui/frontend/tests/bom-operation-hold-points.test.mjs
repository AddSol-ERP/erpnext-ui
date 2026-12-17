import test from "node:test";
import assert from "node:assert/strict";
import { selectOperationApproval } from "../src/components/ChildTable/operationApprovalSelection.js";

test("changing a BOM hold point preserves the other stage and other operation rows", () => {
  const operation = { name: "OP1", operation: "Weld" };
  const rules = [
    { operation_row: "OP1", approval_point: "Before Start", approval_template: "Start" },
    { operation_row: "OP1", approval_point: "After Work", approval_template: "End" },
    { operation_row: "OP2", approval_point: "Before Start", approval_template: "Other" },
  ];
  const changed = selectOperationApproval(rules, operation, 1, "Before Start", "New start");
  assert.deepEqual(changed.map((rule) => rule.approval_template), ["End", "Other", "New start"]);
  const cleared = selectOperationApproval(changed, operation, 1, "After Work", "");
  assert.deepEqual(cleared.map((rule) => rule.approval_template), ["Other", "New start"]);
});

test("new routing rows use their own row index", () => {
  const operation = { operation: "Weld" };
  const rules = [{ operation: "Weld", operation_row_index: 2, approval_point: "Before Start", approval_template: "Other" }];
  assert.deepEqual(selectOperationApproval(rules, operation, 1, "Before Start", "First").map((rule) => rule.approval_template), ["Other", "First"]);
});
