import assert from "node:assert/strict";
import { formatBomNumber } from "../src/components/ChildTable/bomPrecision.js";

assert.equal(formatBomNumber(116115.66666666667, 2), (116115.67).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
assert.equal(formatBomNumber(116115.66666666667, 3), (116115.667).toLocaleString(undefined, { minimumFractionDigits: 3, maximumFractionDigits: 3 }));
assert.equal(formatBomNumber(12.7, 0), (13).toLocaleString());
assert.equal(formatBomNumber(null, 2), "—");
assert.equal(formatBomNumber(12, undefined), "—");
console.log("BOM amount precision display passed");
