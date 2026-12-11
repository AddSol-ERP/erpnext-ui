import assert from "node:assert/strict";
import { applyStockEntryProject } from "../erpnext_ui/frontend/src/components/GenericForm/stockEntryAssignment.js";

const rows = [{ item_code: "A", project: "P1", material_request_item: "R1" }, { item_code: "B", project: "P2", qty: 4 }];
const result = applyStockEntryProject(rows, "P3");
assert.deepEqual(result, [{ item_code: "A", project: "P3", material_request_item: "R1" }, { item_code: "B", project: "P3", qty: 4 }]);
assert.equal(rows[0].project, "P1");
assert.deepEqual(applyStockEntryProject(rows, "").map(row => row.project), ["", ""]);
assert.deepEqual(applyStockEntryProject([], "P3"), []);
