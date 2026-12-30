import assert from "node:assert/strict";
import { workOrderSteps, reorderWorkOrder, moveOperation, operationKey } from "../erpnext_ui/frontend/src/pages/Production/projects/operationSequence.js";

const data = [
  { name: "first", operation: "Cut", sequence_id: "1" },
  { name: "second", operation: "Cut", sequence_id: 1, custom_preferred_start: "2026-12-30" },
  { name: "third", operation: "Weld", sequence_id: 2 },
];
const steps = workOrderSteps(data, row => row.operation);
assert.deepEqual(steps.map(row => row.sequence_id), [1, 1, 2]);
const moved = moveOperation(steps, operationKey(steps[1]), 2.5);
const rules = [{ operation_row: "first" }, { operation_row_index: 2 }];
const result = reorderWorkOrder(data, moved, rules);
assert.deepEqual(result.rows.map(row => row.name), ["first", "third", "second"]);
assert.equal(result.rows[2].custom_preferred_start, data[1].custom_preferred_start);
assert.deepEqual(result.rules, [{ operation_row: "first" }, { operation_row_index: 3 }]);
assert.equal(rules[1].operation_row_index, 2);
assert.equal(data[1].sequence_id, 1);
