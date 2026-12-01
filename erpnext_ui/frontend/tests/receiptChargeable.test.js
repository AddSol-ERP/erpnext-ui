import { test } from "node:test";
import assert from "node:assert/strict";
import { receiptChargeable, receiptChargeableVariance } from "../src/lib/receiptChargeable.js";

test("uses the server's pricing snapshot rather than a stale entered quantity", () => {
  assert.deepEqual(receiptChargeable({}, { custom_pricing_uom: "Kg", custom_chargeable_qty: 10, custom_pricing_snapshot: '{"chargeable_qty":12.5}' }), { quantity: 12.5, unit: "Kg" });
});
test("reads a saved receipt and preserves its pricing unit", () => {
  assert.deepEqual(receiptChargeable({ custom_pricing_uom: "Ltr", custom_chargeable_qty: 8 }), { quantity: 8, unit: "Ltr" });
});
test("does not invent a chargeable quantity for ordinary items", () => {
  assert.equal(receiptChargeable({ qty: 10, uom: "Nos" }), null);
});

test("shows signed variance against the formula estimate", () => {
  assert.deepEqual(receiptChargeableVariance({ custom_pricing_snapshot: '{"chargeable_qty":12,"calculated_chargeable_qty":10}' }), { difference: 2, percent: 20 });
  assert.deepEqual(receiptChargeableVariance({ custom_pricing_snapshot: '{"chargeable_qty":9,"calculated_chargeable_qty":10}' }), { difference: -1, percent: -10 });
});
test("omits variance when it cannot be compared or there is no difference", () => {
  assert.equal(receiptChargeableVariance({ custom_pricing_snapshot: '{"chargeable_qty":10,"calculated_chargeable_qty":10}' }), null);
  assert.equal(receiptChargeableVariance({ custom_pricing_snapshot: '{"chargeable_qty":10,"calculated_chargeable_qty":null}' }), null);
  assert.equal(receiptChargeableVariance({ custom_pricing_snapshot: 'invalid' }), null);
});
