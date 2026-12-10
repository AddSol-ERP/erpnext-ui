import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import BomForm from "../src/pages/Projects/bom/BomForm";

const render = (fields, reviewOpen) => renderToStaticMarkup(<BomForm
  tabs={[{ sections: [{ fields }] }]}
  doc={{ custom_avl_applicable: 1 }} errors={{}} t={(key) => key}
  reviewOpen={reviewOpen} onReviewClose={() => {}} onReviewSave={() => {}}
  renderSection={(section, key) => <div data-section={key}>{section.fields.map((field) => <span key={field.fieldname}>{field.fieldname}</span>)}</div>}
/>);

const vendorFields = [
  { fieldname: "custom_avl_applicable", fieldtype: "Check" },
  { fieldname: "custom_approved_vendor_files", fieldtype: "Table" },
];
const reviewed = render(vendorFields, true);
assert.match(reviewed, /data-section="bom-review-approved-vendors"/);
assert.match(reviewed, /custom_avl_applicable/);
assert.match(reviewed, /custom_approved_vendor_files/);
assert.doesNotMatch(render(vendorFields, false), /bom-review-approved-vendors/);
assert.doesNotMatch(render([], true), /bom-review-approved-vendors/);
console.log("Approved vendor fields appear in BOM review when installed");
