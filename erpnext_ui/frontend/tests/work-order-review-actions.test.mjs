import test from "node:test";
import assert from "node:assert/strict";
import { reviewWorkOrderActions } from "../src/pages/Production/work-order/reviewActions.js";

test("review actions follow release and actual job progress", () => {
  const order = { docstatus: 1, status: "Not Started", operations: [{}] };
  assert.deepEqual(reviewWorkOrderActions(order, [], true, ""), ["release"]);
  assert.deepEqual(reviewWorkOrderActions(order, [{ status: "Open" }], true, ""), ["startNext"]);
  assert.deepEqual(reviewWorkOrderActions({ ...order, status: "In Process" }, [{ status: "Material Transferred" }], true, ""), ["stop"]);
  assert.deepEqual(reviewWorkOrderActions({ ...order, status: "In Process" }, [{ status: "Work In Progress" }], true, ""), ["stop"]);
  assert.deepEqual(reviewWorkOrderActions(order, [{ status: "Work In Progress" }], true, ""), ["stop"]);
  assert.deepEqual(reviewWorkOrderActions({ ...order, status: "Stopped" }, [{ status: "On Hold" }], true, ""), ["reopen"]);
  assert.deepEqual(reviewWorkOrderActions(order, [], false, ""), []);
  assert.deepEqual(reviewWorkOrderActions(order, [], true, "Failed"), []);
  assert.deepEqual(reviewWorkOrderActions({ ...order, docstatus: 0 }, [], true, ""), []);
});
