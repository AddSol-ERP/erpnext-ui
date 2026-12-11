import "../.smoke-tmp/domShim.js";
import assert from "node:assert/strict";
import { renderToString } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import i18n from "@/i18n/index.js";
import ChildTable from "@/components/ChildTable";

const columns = ["item_code", "qty", "project", "custom_store_work_order"].map(field => ({ field, label: field, type: "text" }));
const html = renderToString(<I18nextProvider i18n={i18n}><ChildTable responsiveCards parentScroll simplifiedMaterialEditor title="Items" columns={columns} value={[{ item_code: "ITEM-1", qty: 2, project: "P-1", custom_store_work_order: "WO-1" }]} onChange={() => {}} /></I18nextProvider>);
assert.match(html, /ITEM-1/);
assert.doesNotMatch(html, /WO-1/);
assert.match(html, /aria-label="Edit/);
assert.doesNotMatch(html, /<table|overflow-x-auto|max-h-\[/);
console.log("Stock Entry review renders responsive rows");
