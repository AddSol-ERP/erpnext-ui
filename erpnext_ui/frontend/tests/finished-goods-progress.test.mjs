import assert from "node:assert/strict";
import { finishedGoodsProgress, makeFinishedGoodsCards } from "../src/pages/Production/finished-goods/progress.js";

const requirement = { requiredQty: 100, ordersComplete: true };
assert.equal(finishedGoodsProgress(requirement).stage, "pending");
const orders = [{ name: "WO-1", produced_qty: 30, status: "In Process" }, { name: "WO-2", produced_qty: 10 }];
const jobs = [
  { name: "JC-1", work_order: "WO-1", operation: "Cutting", total_completed_qty: 50 },
  { name: "JC-2", work_order: "WO-1", operation: "Assembly", total_completed_qty: 30 },
];
const partial = finishedGoodsProgress({ ...requirement, workOrders: orders, jobCards: jobs });
assert.equal(partial.stage, "inProgress");
assert.equal(partial.produced, 40);
assert.equal(partial.remaining, 60);
assert.equal(partial.operations.length, 2);
assert.equal(finishedGoodsProgress({ ...requirement, workOrders: [{ name: "WO", produced_qty: 100 }] }).stage, "completed");
assert.equal(finishedGoodsProgress({ ...requirement, ordersComplete: false, workOrders: [{ name: "WO", produced_qty: 100 }] }).stage, "completed");
assert.equal(finishedGoodsProgress({ ...requirement, ordersComplete: false }).remaining, null);
assert.equal(finishedGoodsProgress({ ...requirement, workOrders: [{ name: "WO", produced_qty: 120 }] }).overproduced, 20);
assert.equal(finishedGoodsProgress({ ...requirement, workOrders: [{ name: "WO", docstatus: 2, produced_qty: 100 }] }).stage, "pending");
assert.equal(finishedGoodsProgress({ ...requirement, workOrders: [{ name: "WO" }], jobCards: [{ name: "JC", work_order: "WO", status: "Work In Progress" }] }).stage, "inProgress");
assert.equal(finishedGoodsProgress({ requiredQty: 0, ordersComplete: true }).required, null);
const cards = makeFinishedGoodsCards({ requirements: [{ id: "line", sales_order: "SO", item: "item", uom: "Nos", required_qty: 100 }], work_orders: [
  { name: "WO-1", sales_order: "SO", sales_order_item: "line", item: "item", uom: "Nos", qty: 50, produced_qty: 20 },
  { name: "WO-2", sales_order: "SO", sales_order_item: "line", item: "item", uom: "Kg", qty: 5 },
] });
assert.equal(cards.length, 2);
assert.equal(cards[0].progress.produced, 20);
assert.equal(cards[1].id, "work-order:WO-2");
console.log("Finished goods progress checks passed");
