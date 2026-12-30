import assert from "node:assert/strict";
import { normalizeOperationPreview } from "../erpnext_ui/frontend/src/pages/Production/projects/operationSequence.js";

const rows = [{ operation: "Cut" }];
const catalog = [{ operation: "Drill" }];
for (const input of [rows, { rows }, { rows, catalog: null }]) {
  assert.deepEqual(normalizeOperationPreview(input), { rows, canEditList: false, catalog: [] });
}
for (const input of [null, undefined, {}, [], { rows: {} }, { rows: null, catalog }]) {
  assert.equal(normalizeOperationPreview(input), null);
}
assert.deepEqual(normalizeOperationPreview({ rows, catalog }), { rows, canEditList: true, catalog: [...rows, ...catalog] });
assert.equal(normalizeOperationPreview({ rows, catalog: [] }).canEditList, true);
