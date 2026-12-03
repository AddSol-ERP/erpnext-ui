import { test } from "node:test";
import assert from "node:assert/strict";
import { requiresPurchaseInspection } from "../src/lib/receiptInspection.js";

test("only offers inspection for the matching item with purchase inspection enabled", () => {
  assert.equal(requiresPurchaseInspection({ item_code: "A", inspection_required_before_purchase: 1 }, "A"), true);
  assert.equal(requiresPurchaseInspection({ item_code: "A", inspection_required_before_purchase: "1" }, "A"), true);
  assert.equal(requiresPurchaseInspection({ item_code: "A", inspection_required_before_purchase: 0 }, "A"), false);
  assert.equal(requiresPurchaseInspection({ item_code: "A", inspection_required_before_purchase: 1 }, "B"), false);
  assert.equal(requiresPurchaseInspection({ item_code: "A" }, "A"), false);
  assert.equal(requiresPurchaseInspection(null, "A"), false);
});
