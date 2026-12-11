import assert from "node:assert/strict";
import { issueErrorDetails } from "../erpnext_ui/frontend/src/pages/Store/indents/issueError.js";

const item = "MS Square Bar Bright-12x6000x12";
const message = `Valuation Rate for the Item <a href="https://qa.example">${item}</a>, is required to do accounting entries for Stock Entry MAT-STE-00046.<br><br>Here are the options`;
assert.equal(issueErrorDetails(new Error(message), [{ item_code: item }]).type, "valuation");
assert.equal(issueErrorDetails(new Error(message), [{ item_code: item }]).itemCode, item);
assert.equal(issueErrorDetails(new Error("<b>Not enough stock</b><br>Check warehouse")).message, "Not enough stock\nCheck warehouse");
assert.equal(issueErrorDetails(new Error("Permission denied")).type, "other");
