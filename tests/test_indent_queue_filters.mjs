import assert from "node:assert/strict";
import { matchesRequestReferences } from "../erpnext_ui/frontend/src/pages/Store/indents/queueFilters.js";

const request = { projects: ["P1", "P2"], work_order: "WO1", custom_store_work_order: "WO2" };
assert.equal(matchesRequestReferences(request, { project: "P2", work_order: "WO2" }), true);
assert.equal(matchesRequestReferences(request, { project: "P3" }), false);
assert.equal(matchesRequestReferences(request, { work_order: "WO3" }), false);
assert.equal(matchesRequestReferences({}, {}), true);
assert.equal(matchesRequestReferences({}, { project: "P1" }), false);
