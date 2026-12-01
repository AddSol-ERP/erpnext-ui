import assert from "node:assert/strict";
import { isAllowedManufacturingDoctype } from "../src/pages/Production/projects/allowedDoctypes.js";

for (const doctype of ["Operation", "UI Operation Approval Perspective", "UI Operation Approval Instruction", "BOM", "Work Order"]) {
  assert.equal(isAllowedManufacturingDoctype(doctype), true, doctype);
}
assert.equal(isAllowedManufacturingDoctype("User"), false);
assert.equal(isAllowedManufacturingDoctype(""), true);
console.log("Manufacturing doctype guard passed");
