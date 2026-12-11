import assert from "node:assert/strict";
import { addRequestScan } from "../erpnext_ui/frontend/src/pages/Store/indents/scanTracking.js";

const item = { item_code: "PLATE", warehouse: "Stores", outstanding_qty: 2, qc_batch: "B1" };
const scan = { item_code: "PLATE", serial_no: "S1", batch_no: "B1", warehouse: "Stores", qty: 1, label_id: "one" };
const rows = addRequestScan(item, [], scan);
assert.equal(rows.length, 1);
assert.throws(() => addRequestScan(item, rows, scan, rows), /duplicate/);
assert.throws(() => addRequestScan(item, [], { ...scan, item_code: "OTHER" }), /itemMismatch/);
assert.throws(() => addRequestScan(item, [], { ...scan, batch_no: "B2" }), /requestTrackingMismatch/);
assert.throws(() => addRequestScan(item, [], { ...scan, warehouse: "Other" }), /warehouseMismatch/);
assert.throws(() => addRequestScan(item, rows, { ...scan, serial_no: "S2", label_id: "two", qty: 2 }, rows), /invalid/);
assert.throws(() => addRequestScan({ ...item, outstanding_qty: 1 }, rows, { ...scan, serial_no: "S2", label_id: "two" }, rows), /requestQuantityExceeded/);
