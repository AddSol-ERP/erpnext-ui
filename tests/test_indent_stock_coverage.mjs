import assert from "node:assert/strict";
import { stockCoverage } from "../erpnext_ui/frontend/src/pages/Store/indents/stockCoverage.js";

const item = { outstanding_qty: 5 };
assert.equal(stockCoverage(item), "unknown");
assert.equal(stockCoverage({ ...item, warehouse_stock_qty: 0 }), "none");
assert.equal(stockCoverage({ ...item, warehouse_stock_qty: 3 }), "partial");
assert.equal(stockCoverage({ ...item, warehouse_stock_qty: 5 }), "covered");
assert.equal(stockCoverage({ ...item, warehouse_stock_qty: 10, qc_serial: "S1" }), "tracked");
assert.equal(stockCoverage(item, true), "incoming");
