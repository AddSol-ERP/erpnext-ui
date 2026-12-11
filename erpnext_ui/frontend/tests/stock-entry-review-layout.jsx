import "../.smoke-tmp/domShim.js";
import assert from "node:assert/strict";
import { renderToString } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import i18n from "@/i18n/index.js";
import StockEntryReviewLayout from "@/components/StockEntry/StockEntryReviewLayout";

const html = renderToString(<I18nextProvider i18n={i18n}><StockEntryReviewLayout doc={{ stock_entry_type: "Material Transfer" }} setup={<span>SETUP_FIELDS</span>} items={<span>ITEM_FIELDS</span>} onFullForm={() => {}} /></I18nextProvider>);
assert.match(html, /SETUP_FIELDS/);
assert.match(html, /ITEM_FIELDS/);
assert.match(html, /aria-expanded="true"/);
assert.doesNotMatch(html, /overflow-x-auto|overflow-y-auto/);
console.log("Stock Entry review uses setup and items layout");
