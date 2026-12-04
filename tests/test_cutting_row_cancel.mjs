import assert from "node:assert/strict";
import { cancelRowDraft } from "../erpnext_ui/frontend/src/components/ChildTable/cancelRowDraft.js";
import { shouldPreventModalOutsideClose } from "../erpnext_ui/frontend/src/components/modalOutsideInteraction.js";

const original = { job_card: "JC-1", work_order: "WO-1" };
const another = { job_card: "JC-2" };
assert.deepEqual(cancelRowDraft([original, { job_card: "" }], 1, { isNew: true }), [original]);
assert.deepEqual(cancelRowDraft([{ job_card: "CHANGED" }, another], 0, { isNew: false, value: original }), [original, another]);
assert.deepEqual(cancelRowDraft([original], 0, null), [original]);
assert.equal(shouldPreventModalOutsideClose({ target: { closest: () => ({}) } }, false), true);
assert.equal(shouldPreventModalOutsideClose({ target: { closest: () => null } }, false), false);
assert.equal(shouldPreventModalOutsideClose({ target: null }, true), true);
console.log("Cutting row cancellation checks passed");
