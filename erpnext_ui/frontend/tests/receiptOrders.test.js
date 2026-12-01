import { test } from "node:test";
import assert from "node:assert/strict";
import { receiptOrderCompatible } from "../src/lib/receiptOrders.js";

const receipt = { supplier: "Supplier A", company: "Company A", currency: "INR", conversion_rate: 1 };
test("accepts orders in the same currency even when their exchange rates differ", () => {
  assert.equal(receiptOrderCompatible(receipt, { ...receipt, conversion_rate: 2 }), true);
});
test("rejects orders with incompatible supplier, company, currency or rate", () => {
  for (const [field, value] of Object.entries({ supplier: "Supplier B", company: "Company B", currency: "USD", is_subcontracted: 1, supplier_warehouse: "Subcontractor Warehouse" })) {
    assert.equal(receiptOrderCompatible(receipt, { ...receipt, [field]: value }), false, field);
  }
});
