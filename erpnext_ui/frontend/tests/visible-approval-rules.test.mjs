import test from "node:test";
import assert from "node:assert/strict";
import { visibleApprovalRules } from "../src/pages/Production/job-cards/visibleApprovalRules.js";

test("after-work approvals appear only after work has been recorded", () => {
  const rules = [{ name: "before", approval_point: "Before Start" }, { name: "after", approval_point: "After Work" }, { name: "done", approval_point: "After Work", approved_by: "user" }];
  assert.deepEqual(visibleApprovalRules(rules, false).map((rule) => rule.name), ["before"]);
  assert.deepEqual(visibleApprovalRules(rules, true).map((rule) => rule.name), ["before", "after"]);
});
