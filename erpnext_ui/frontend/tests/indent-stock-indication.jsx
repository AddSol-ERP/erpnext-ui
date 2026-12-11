import "../.smoke-tmp/domShim.js";
import assert from "node:assert/strict";
import { renderToString } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import i18n from "@/i18n/index.js";
import StockAvailability from "@/pages/Store/indents/StockAvailability";

await i18n.changeLanguage("en");
const render = (item) => renderToString(<I18nextProvider i18n={i18n}><StockAvailability item={{ outstanding_qty: 5, stock_uom: "Nos", ...item }} /></I18nextProvider>);
assert.match(render({ warehouse_stock_qty: 5 }), /Available on hand/);
assert.match(render({ warehouse_stock_qty: 2 }), /Partially available on hand/);
assert.match(render({ warehouse_stock_qty: 0 }), /No stock on hand/);
assert.match(render({ warehouse_stock_qty: null }), /Stock unknown/);
assert.match(render({ warehouse_stock_qty: 5, qc_serial: "S1" }), /Check serial or batch/);
const compact = renderToString(<I18nextProvider i18n={i18n}><StockAvailability compact item={{ outstanding_qty: 5, stock_uom: "Nos", warehouse_stock_qty: 2 }} /></I18nextProvider>);
assert.match(compact, /aria-label="Partially available on hand · Warehouse on hand: 2 Nos"/);
assert.doesNotMatch(compact, /Partially available on hand<\/span>/);
console.log("Stock indicators distinguish coverage and unknown tracking");
