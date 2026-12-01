import assert from "node:assert/strict";
import { salesOrderStockQuantity, validSalesOrderQuantity } from "../src/pages/Production/projects/salesOrderQuantity.js";

const item = { row: "ROW-1", item_code: "FG", stock_qty: 60 };
assert.equal(validSalesOrderQuantity(item, 60), true);
assert.equal(validSalesOrderQuantity(item, 12), true);
for (const qty of ["", 0, -1, 61, "invalid"]) assert.equal(validSalesOrderQuantity(item, qty), false);
assert.equal(validSalesOrderQuantity({ ...item, row: "" }, 1), false);
assert.equal(validSalesOrderQuantity(null, 1), false);
assert.equal(salesOrderStockQuantity({ qty: 5, uom: "Nos", stock_uom: "Nos" }), 5);
assert.equal(salesOrderStockQuantity({ qty: 5, uom: "Box", stock_uom: "Nos", conversion_factor: 10 }), 50);
assert.equal(salesOrderStockQuantity({ qty: 5, uom: "Box", stock_uom: "Nos" }), null);
assert.equal(validSalesOrderQuantity({ ...item, stock_qty: undefined, qty: 5, uom: "Box", stock_uom: "Nos" }, 1), false);
console.log("Sales order planning quantity validation passed");
