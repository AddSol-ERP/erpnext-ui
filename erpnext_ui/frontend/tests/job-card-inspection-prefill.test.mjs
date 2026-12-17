import test from "node:test";
import assert from "node:assert/strict";
import { parseInspectionPrefill } from "../src/lib/inspectionPrefill.js";
import { getReferenceItemRows } from "../src/pages/Quality/entry/InspectionForm/referenceItems.js";

test("job card inspection prefill includes the operation template and source", () => {
  const params = new URLSearchParams({ inspection_type: "In Process", reference_type: "Job Card", reference_name: "JC-1", item_code: "FG-1", quality_inspection_template: "Operation QC" });
  assert.deepEqual(parseInspectionPrefill(params), { inspection_type: "In Process", reference_type: "Job Card", reference_name: "JC-1", item_code: "FG-1", template: "Operation QC" });
});

test("job card reference includes its finished good and tracking", () => {
  const rows = getReferenceItemRows({ doctype: "Job Card", production_item: "FG-1", item_name: "Tank", batch_no: "B1", serial_no: "S1", items: [{ item_code: "RAW" }] });
  assert.deepEqual(rows[0], { item_code: "FG-1", item_name: "Tank", batch_no: "B1", serial_no: "S1" });
  assert.equal(rows[1].item_code, "RAW");
});
