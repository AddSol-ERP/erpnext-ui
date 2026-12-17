import test from "node:test";
import assert from "node:assert/strict";
import { applyWorkOrderItemDefaults, workOrderItemAmount, workOrderMaterials } from "../src/components/ChildTable/workOrderMaterials.js";

test("filtering and paging retain original row indexes for edit and delete", () => {
  const rows = Array.from({ length: 18 }, (_, index) => ({ item_code: `ITEM-${index}`, source_warehouse: index === 12 ? "Special" : "Main" }));
  assert.deepEqual(workOrderMaterials(rows, "special", 1, 8).rows.map((item) => item.rowIndex), [12]);
  assert.deepEqual(workOrderMaterials(rows, "", 2, 8).rows.map((item) => item.rowIndex), [8, 9, 10, 11, 12, 13, 14, 15]);
  assert.equal(workOrderMaterials(rows.slice(0, 8), "", 3, 8).activePage, 1);
});

test("item defaults fill details and preserve changes made during lookup", () => {
  const initial = { item_name: "", description: "", stock_uom: "", source_warehouse: "" };
  const defaults = { item_name: "Plate", description: "Steel plate", stock_uom: "Nos", source_warehouse: "Item warehouse" };
  assert.deepEqual(applyWorkOrderItemDefaults({ ...initial, description: "Edited" }, initial, defaults, "Work order warehouse"), {
    item_name: "Plate", description: "Edited", stock_uom: "Nos", source_warehouse: "Work order warehouse", allow_alternative_item: "", include_item_in_manufacturing: "",
  });
  assert.equal(applyWorkOrderItemDefaults(initial, initial, defaults, "").source_warehouse, "Item warehouse");
  assert.equal(applyWorkOrderItemDefaults({ ...initial, source_warehouse: "Selected" }, initial, defaults, "Work order warehouse").source_warehouse, "Selected");
});

test("work order amount follows required quantity and rate", () => {
  assert.equal(workOrderItemAmount({ required_qty: 2.5, rate: 12 }), 30);
  assert.equal(workOrderItemAmount({ required_qty: 2, rate: "" }), 0);
});
