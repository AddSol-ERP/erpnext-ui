import assert from "node:assert/strict";
import { productionQuantityText } from "../erpnext_ui/frontend/src/pages/Production/projects/productionQuantity.js";

const line = { qty: 10, stock_qty: 125, stock_uom: "Kg", uom: "Nos", conversion_factor: 12.5 };
assert.equal(productionQuantityText(line, "37.5"), "37.5 Kg = 3 Nos × 12.5 Kg/Nos");
assert.equal(productionQuantityText(line, 125), "125 Kg = 10 Nos × 12.5 Kg/Nos");
assert.equal(productionQuantityText(line, ""), "—");
assert.equal(productionQuantityText({ uom: "Nos", stock_uom: "Nos" }, 5), "5 Nos");
assert.equal(productionQuantityText({ uom: "Kg", stock_uom: "Kg" }, 425.25), "425.25 Kg");
