import test from "node:test";
import assert from "node:assert/strict";
import { cancelRowDraft } from "../src/components/ChildTable/cancelRowDraft.js";

test("cancelling a new row removes it without altering the other rows", () => {
  const original = { item_code: "EXISTING" };
  assert.deepEqual(cancelRowDraft([original, { item_code: "" }], 1, { isNew: true }), [original]);
});

test("cancelling an edit restores its original values", () => {
  const original = { item_code: "RAW", qty: 2 };
  const other = { item_code: "OTHER", qty: 4 };
  assert.deepEqual(cancelRowDraft([{ ...original, qty: 8 }, other], 0, { isNew: false, value: original }), [original, other]);
});
