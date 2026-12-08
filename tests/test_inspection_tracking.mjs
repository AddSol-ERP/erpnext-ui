import assert from "node:assert/strict";
import { availableTrackingOptions, expandReferenceTrackingRows, isReceiptRowInspected, pendingReferenceRows, splitSerialNumbers } from "../erpnext_ui/frontend/src/lib/inspectionTracking.js";

const serialRow = { item_code: "SHEET", batch_no: "B1", serial_no: ["S1", "S2"] };
const inspections = [
  { item_code: "SHEET", batch_no: "B1" },
  { item_code: "SHEET", batch_no: "B1", item_serial_no: "S1" },
];
assert.deepEqual(pendingReferenceRows([serialRow], inspections)[0].serial_no, ["S2"]);
assert.equal(isReceiptRowInspected(serialRow, inspections), false);
const all = [...inspections, { item_code: "SHEET", batch_no: "B1", item_serial_no: "S2" }];
assert.deepEqual(pendingReferenceRows([serialRow], all), []);
assert.equal(isReceiptRowInspected(serialRow, all), true);
const batchRow = { item_code: "SHEET", batch_no: "B1" };
assert.equal(isReceiptRowInspected(batchRow, [inspections[1]]), false);
assert.equal(pendingReferenceRows([batchRow], [inspections[1]]).length, 1);
assert.equal(isReceiptRowInspected(batchRow, [inspections[0]]), true);
assert.deepEqual(pendingReferenceRows([batchRow], [inspections[0]]), []);
const itemRow = { item_code: "SHEET" };
assert.equal(isReceiptRowInspected(itemRow, [inspections[1]]), false);
assert.equal(pendingReferenceRows([itemRow], [inspections[1]]).length, 1);
assert.equal(isReceiptRowInspected(itemRow, [{ item_code: "SHEET" }]), true);
assert.deepEqual(splitSerialNumbers(["S1\nS2", "S3,S4"]), ["S1", "S2", "S3", "S4"]);
console.log("Inspection tracking checks passed");

const groups = expandReferenceTrackingRows({ item_code: "SHEET", serial_no: "S1,S2" }, [{ item_code: "SHEET", batch_no: "B1", serial_no: "S1" }, { item_code: "SHEET", batch_no: "B2", serial_no: "S2" }]);
assert.deepEqual(groups.map((row) => [row.batch_no, row.serial_no]), [["B1", ["S1"]], ["B2", ["S2"]]]);
assert.deepEqual(pendingReferenceRows(groups, [{ item_code: "SHEET", batch_no: "B1", item_serial_no: "S1" }]).map((row) => row.serial_no), [["S2"]]);

const pendingRows = pendingReferenceRows([serialRow], inspections);
assert.deepEqual(availableTrackingOptions(pendingRows, { batch: "B1", serial: "S1" }).serials, ["S2"]);
assert.deepEqual(availableTrackingOptions(pendingRows, { batch: "B1", serial: "S1", preserveCurrent: true }).serials, ["S2", "S1"]);
