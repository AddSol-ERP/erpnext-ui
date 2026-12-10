import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import BomForm from "../src/pages/Projects/bom/BomForm";

const render = (fields, reviewOpen, doc = {}) => renderToStaticMarkup(<BomForm
  tabs={[{ sections: [{ fields }] }]}
  doc={doc} errors={{}} t={(key) => key}
  reviewOpen={reviewOpen} onReviewClose={() => {}} onReviewSave={() => {}}
  renderSection={(section, key) => <div key={key} data-section={key}>{section.action}{section.fields.map((field) => <span key={field.fieldname}>{field.fieldname}</span>)}</div>}
/>);

const vendorFields = [
  { fieldname: "custom_avl_applicable", fieldtype: "Check" },
  { fieldname: "custom_approved_vendor_files", fieldtype: "Table" },
];
const reviewed = render(vendorFields, true, { custom_avl_applicable: 1, custom_approved_vendor_files: [{ vendor_file: "/private/files/vendor.pdf" }] });
assert.equal((reviewed.match(/bomForm\.approvedVendors/g) || []).length, 2);
assert.match(reviewed, /bomReview.vendorFiles/);
assert.match(reviewed, /common.add/);
assert.match(render(vendorFields, true), /bomReview.vendorNotEnabled/);
assert.match(render(vendorFields, false), /bomForm.approvedVendors/);
assert.doesNotMatch(render([], true), /bomForm.approvedVendors/);
console.log("Approved vendor action and review appear only when installed");
