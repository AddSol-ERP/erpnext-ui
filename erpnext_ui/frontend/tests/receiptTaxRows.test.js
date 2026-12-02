import { test } from "node:test";
import assert from "node:assert/strict";
import { hasInvalidReceiptTaxReference, moveReceiptTax, removeReceiptTax } from "../src/lib/receiptTaxRows.js";

const charge = (description) => ({ charge_type: "Actual", description });
const tax = (description, row_id) => ({ charge_type: "On Previous Row Total", description, row_id });

test("moving a new freight charge above taxes preserves the referenced source", () => {
  const rows = [charge("freight"), charge("insurance"), tax("GST", "1")];
  const moved = moveReceiptTax(rows, 1, 0);
  assert.deepEqual(moved.map((row) => row.description), ["insurance", "freight", "GST"]);
  assert.equal(moved[2].row_id, "2");
});
test("does not allow a tax to precede the row it references", () => {
  assert.equal(moveReceiptTax([charge("freight"), tax("GST", "1")], 1, 0), null);
});
test("deletion preserves references, and rejects removing a referenced charge", () => {
  const rows = [charge("other"), charge("freight"), tax("GST", "2")];
  assert.equal(removeReceiptTax(rows, 1), null);
  assert.equal(removeReceiptTax(rows, 0)[1].row_id, "1");
});
test("requires every previous-row tax to reference an earlier row", () => {
  assert.equal(hasInvalidReceiptTaxReference([charge("freight"), tax("GST", "1")]), false);
  for (const value of ["", "2", "0", "1.5"]) assert.equal(hasInvalidReceiptTaxReference([charge("freight"), tax("GST", value)]), true);
});
