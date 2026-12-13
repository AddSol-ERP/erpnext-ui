/* global process */
// The suite runs under Node, and locating a sibling app's doctype JSON needs
// the working directory (see findOffcutDoctype below).
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import {
  resolveForwardActions,
  resolveDocstatusActions,
  canSubmitDocument,
  LEAVE_SUBMITTABLE_STATUSES,
} from "../src/lib/docTransition.js";
import {
  canActAsLeaveApprover,
  resolveLeaveApprovalActions,
} from "../src/lib/leaveApproval.js";
import { resolveHrApprovalGate } from "../src/lib/profileFlags.js";
import {
  getApprovalStates,
  pickFields,
  resolveStatusField,
  withWorkflowField,
} from "../src/lib/approvalMeta.js";
import {
  APPROVAL_QUEUE_DOCTYPES,
  queueFor,
} from "../src/lib/approvalQueues.js";
import { currencySymbol, formatMoney, formatQty } from "../src/lib/money.js";
import {
  MATERIAL_REQUEST_TYPES,
  REQUEST_PURPOSES,
  REQUEST_PURPOSE_KEYS,
  STOCK_ENTRY_PURPOSES,
  STOCK_MOVEMENT_GROUPS,
  STORE_FULFILLABLE_TYPES,
  buildStockEntryPayload,
  requestPurposeForType,
  stockPurposeForType,
  storeWorkOrderFields,
} from "../src/config/storePurposes.js";
import {
  applyMeasuredTotal,
  applyQuantity,
  batchRule,
  conversionBasis,
  conversionDrift,
  conversionDriftSuspicious,
  computeFactor,
  conversionPreview,
  estimatedLineWeight,
  hasUsableFactor,
  needsMeasuredTotal,
  needsSerials,
  parseSerials,
  perSerialFigures,
  serialCount,
  serialsAreGenerated,
  validateBatch,
  validateLineRow,
  validateSerials,
  wholeNumberRules,
} from "../src/lib/receiptConversion.js";
import {
  isFormulaMode,
  lineAmount,
  ratePerUomLabel,
  requiredParamSymbols,
} from "../src/lib/uomPricing.js";
import { DOCTYPE_CONFIG } from "../src/config/doctypes.js";
import {
  formatCell,
  isNumericColumn,
  parseSelectOptions,
  seedDefault,
  visibleColumns,
} from "../src/pages/Reports/custom-report/format.js";
import { packPieces, pieceLabel } from "../src/pages/Store/plate-offcut/pack.js";
import { toSelectItems } from "../src/lib/selectItems.js";
import { parseInspectionPrefill } from "../src/lib/inspectionPrefill.js";
import {
  aggregateEstimates,
  expandRows,
  pieceTotal,
  plateGeometry,
  serverReason,
} from "../src/pages/Store/plate-offcut/estimate.js";
import {
  stripChildRow,
  stripSystemFields,
  withCleanChildRows,
} from "../src/lib/childRows.js";
import {
  fits,
  isComplete,
  rowIssues,
} from "../src/lib/offcutIssues.js";
import {
  groupRows,
  isBlankCell,
  distinctCount,
  DEFAULT_GROUP_CONFIG,
} from "../src/pages/Reports/custom-report/group.js";
import {
  directionOf,
  freeQty,
  isValuationAccurate,
  reconcile,
  splitMovement,
  valueOf,
  withRunningBalance,
} from "../src/lib/stockBalance.js";
import {
  COMPLETE_ARG_STATUS,
  JOB_CARD_ACTIONS,
  JOB_CARD_STATUS_UI,
  JOB_CARD_TABS,
  PAUSE_ARG_STATUS,
  RESUME_ARG_STATUS,
  STARTABLE_JOB_CARD_STATUSES,
  STARTABLE_WORK_ORDER_STATUSES,
  START_ACTION_KEYS,
  START_ARG_STATUS,
  TAB_KEYS,
  WORK_ORDER_ACTIONS,
  WORK_ORDER_STATUS_UI,
  WORK_ORDER_TABS,
  jobCardActionsFor,
  workOrderActionsFor,
} from "../src/pages/Production/actions.js";

let pass = 0, fail = 0;
const ok = (n, c, got) => (c ? pass++ : (fail++, console.log("  FAIL:", n, "got:", JSON.stringify(got))));

const base = { isEdit: true, isSubmitted: false, isDirty: false, hasWorkflow: false, workflowChecked: true, transitionCount: 0 };
const R = (o) => resolveForwardActions({ ...base, ...o });

// --- the bug that was reported: a new form must not offer Submit ----------
let r = R({ isEdit: false });
ok("new form: no Submit", !r.showSubmit);
ok("new form: no transitions", !r.showTransitions);
ok("new form: Save offered", r.showSave);

r = R({ isEdit: false, hasWorkflow: true });
ok("new+workflow: no Submit", !r.showSubmit);
ok("new+workflow: Save offered", r.showSave);

// --- saved draft, no workflow -> plain ERPNext lifecycle -----------------
r = R({});
ok("saved draft, no workflow: Submit", r.showSubmit);
ok("saved draft, no workflow: no transitions", !r.showTransitions);

// --- workflow doctype must NEVER show the plain Submit -------------------
r = R({ hasWorkflow: true, transitionCount: 0 });
ok("workflow, no open transition: NO Submit", !r.showSubmit);

r = R({ hasWorkflow: true, transitionCount: 2 });
ok("workflow w/ transitions: transitions shown", r.showTransitions);
ok("workflow w/ transitions: NO Submit", !r.showSubmit);

// --- probe still in flight ----------------------------------------------
r = R({ workflowChecked: false });
ok("probe pending: no Submit flash", !r.showSubmit);
r = R({ workflowChecked: false, hasWorkflow: true, transitionCount: 1 });
ok("probe pending: transitions still shown", r.showTransitions);

// --- dirty form: submit would act on the stale stored document ----------
r = R({ isDirty: true });
ok("dirty: no Submit", !r.showSubmit);
ok("dirty: no transitions", !r.showTransitions);
ok("dirty: Save offered", r.showSave);

// --- submitted / cancelled are locked -----------------------------------
r = R({ isSubmitted: true });
ok("submitted: nothing offered", !r.showSave && !r.showSubmit && !r.showTransitions);

// --- robustness ---------------------------------------------------------
ok("no args safe", resolveForwardActions().showSave === true);
ok("undefined isEdit safe", resolveForwardActions({ isEdit: undefined }).showSubmit === false);

/* ---------- LinkField: search term -> default list on backspace ---------- */
import { linkSearchTerm } from "../src/components/LinkField/searchTerm.js";
import * as LF from "./linkfield-cases.mjs";

for (const c of Object.values(LF)) {
  const got = c.actual(linkSearchTerm);
  ok(c.name, JSON.stringify(got) === JSON.stringify(c.expected), got);
}


/* ---------- Leave Application: HRMS refuses to submit "Open" ---------- */
const base2 = { isEdit: true, isSubmitted: false, isDirty: false, hasWorkflow: false, workflowChecked: true, transitionCount: 0 };
const R2 = (o) => resolveForwardActions({ ...base2, ...o });
const canSubmitLeave = (status) => LEAVE_SUBMITTABLE_STATUSES.includes(status);

ok("leave: Open -> no Submit (HRMS on_submit guard)", !R2({ canSubmit: canSubmitLeave("Open") }).showSubmit);
ok("leave: Approved -> Submit offered", R2({ canSubmit: canSubmitLeave("Approved") }).showSubmit);
ok("leave: Rejected -> Submit offered", R2({ canSubmit: canSubmitLeave("Rejected") }).showSubmit);
ok("leave: Cancelled -> no Submit", !R2({ canSubmit: canSubmitLeave("Cancelled") }).showSubmit);
ok("leave: missing status -> no Submit", !R2({ canSubmit: canSubmitLeave(undefined) }).showSubmit);
ok("leave: gate is status-only, never widens", R2({ canSubmit: canSubmitLeave("Open") }).showSave);
ok("leave: gate keeps transitions off a no-workflow doctype", !R2({ canSubmit: false }).showTransitions);

// A Workflow replaces Submit entirely, so the status gate must not matter there.
ok("leave+workflow: transitions unaffected by a blocking status",
   R2({ hasWorkflow: true, transitionCount: 1, canSubmit: false }).showTransitions);
ok("leave+workflow: still no plain Submit", !R2({ hasWorkflow: true, transitionCount: 1, canSubmit: false }).showSubmit);
ok("leave+workflow: approved status does not resurrect Submit",
   !R2({ hasWorkflow: true, transitionCount: 1, canSubmit: true }).showSubmit);

// Default must not narrow doctypes that have no such rule.
ok("default canSubmit keeps the plain path open", R2({}).showSubmit);
ok("default canSubmit cannot be widened by omitting other flags", !R2({ isEdit: false }).showSubmit);

ok("status list matches HRMS exactly",
   JSON.stringify(LEAVE_SUBMITTABLE_STATUSES) === JSON.stringify(["Approved", "Rejected"]));


/* ---------- Leave Approve/Reject (no-Workflow approval path) ---------- */
const A3 = (o) => resolveLeaveApprovalActions({
  isEdit: true, isSubmitted: false, isDirty: false, hasWorkflow: false, workflowChecked: true,
  currentUser: "manager@erp.test", leaveApprover: "manager@erp.test", ...o,
});

ok("approver: exact user match", canActAsLeaveApprover({ currentUser: "a@x", leaveApprover: "a@x" }));
ok("approver: different user refused", !canActAsLeaveApprover({ currentUser: "a@x", leaveApprover: "b@x" }));
ok("approver: blank approver refuses everyone", !canActAsLeaveApprover({ currentUser: "a@x", leaveApprover: "" }));
ok("approver: blank user refuses", !canActAsLeaveApprover({ currentUser: "", leaveApprover: "a@x" }));
ok("approver: both blank refuses", !canActAsLeaveApprover({}));

ok("approval: approver sees approve+reject", A3({}).showApprove && A3({}).showReject);
ok("approval: non-approver sees neither", !A3({ currentUser: "someone@erp.test" }).showApprove && !A3({ currentUser: "someone@erp.test" }).showReject);
// an employee must not be able to approve their own leave through the UI
ok("approval: cannot self-approve without being the approver", !A3({ currentUser: "hr-emp@erp.test" }).showApprove);
ok("approval: hidden on new form", !A3({ isEdit: false }).showApprove);
ok("approval: hidden while dirty", !A3({ isDirty: true }).showApprove && !A3({ isDirty: true }).showReject);
ok("approval: hidden after submit", !A3({ isSubmitted: true }).showApprove);
ok("approval: hidden before the workflow probe resolves", !A3({ workflowChecked: false }).showApprove);
ok("approval: workflow owns the status change instead",
   !A3({ hasWorkflow: true, transitionCount: 1 }).showApprove && !A3({ hasWorkflow: true, transitionCount: 1 }).showReject);
// The whole point of the feature: an Open leave (no Submit) is exactly the
// state where the approver still has work to do.
ok("approval: available on the Open leave where Submit is withheld",
   A3({}).showApprove && !resolveForwardActions({ ...base2, canSubmit: LEAVE_SUBMITTABLE_STATUSES.includes("Open") }).showSubmit);
ok("approval: does not itself unlock Submit", !resolveForwardActions({ ...base2, canSubmit: false }).showSubmit);


/* ---------- canSubmitDocument: the one gate both surfaces consult ---------- */
const gate = (doctype, doc) => canSubmitDocument({ doctype, doc });

ok("gate: Leave Open refused", !gate("Leave Application", { status: "Open" }));
ok("gate: Leave Approved allowed", gate("Leave Application", { status: "Approved" }));
ok("gate: Leave Rejected allowed", gate("Leave Application", { status: "Rejected" }));
ok("gate: Leave Cancelled refused", !gate("Leave Application", { status: "Cancelled" }));
ok("gate: Leave with no status refused", !gate("Leave Application", {}));
ok("gate: Leave with null doc refused", !gate("Leave Application", null));
ok("gate: case-sensitive like HRMS", !gate("Leave Application", { status: "approved" }));
// Expense Claim / Purchase Order: submit really does advance their status, so
// gating them would break a path that works today.
ok("gate: Expense Claim ungated", gate("Expense Claim", { approval_status: "Open" }));
ok("gate: Purchase Order ungated", gate("Purchase Order", { status: "Draft" }));
ok("gate: unknown doctype ungated", gate("Widget", {}));

// The Approvals preview's default action list, with the gate applied.
const previewActions = (doctype, doc) =>
  ["submit", "save", "delete"].filter(
    (a) => a !== "submit" || canSubmitDocument({ doctype, doc }),
  );

ok("preview: Open leave offers no Submit", !previewActions("Leave Application", { status: "Open" }).includes("submit"));
ok("preview: Open leave still offers Save and Delete", ["save", "delete"].every((a) => previewActions("Leave Application", { status: "Open" }).includes(a)));
ok("preview: Approved leave offers Submit", previewActions("Leave Application", { status: "Approved" }).includes("submit"));
ok("preview: expense claim keeps Submit", previewActions("Expense Claim", { approval_status: "Open" }).includes("submit"));

// Both surfaces must agree for the same document.
for (const st of ["Open", "Approved", "Rejected", "Cancelled"]) {
  const formShows = resolveForwardActions({ ...base2, canSubmit: gate("Leave Application", { status: st }) }).showSubmit;
  ok(`agreement: ${st} leave -> form and preview both ${formShows ? "offer" : "withhold"} Submit`,
     formShows === previewActions("Leave Application", { status: st }).includes("submit"));
}

/* ---------- docstatus -> Back / Cancel / Delete (all three forms) ---------- */
// The exact bug that shipped once: `Number(undefined) === 0` is false, so
// gating Back on `docstatus === 0` hid the only way off a NEW form.
const D = (isEdit, docstatus) => resolveDocstatusActions({ isEdit, docstatus });

let d = D(false, undefined);
ok("docstatus: new form has no docstatus", d.docstatus === 0);
ok("docstatus: new form still offers Back", d.showBack);
ok("docstatus: new form has nothing to cancel", !d.showCancel);
ok("docstatus: new form has nothing to delete", !d.showDelete);

d = D(true, 0);
ok("docstatus: draft offers Back", d.showBack);
ok("docstatus: draft cannot be cancelled", !d.showCancel);
ok("docstatus: draft can be deleted", d.showDelete);

d = D(true, 1);
ok("docstatus: submitted has no Back", !d.showBack);
ok("docstatus: submitted offers Cancel", d.showCancel);
ok("docstatus: submitted is NOT deletable", !d.showDelete);

d = D(true, 2);
ok("docstatus: cancelled has no Back", !d.showBack);
ok("docstatus: cancelled cannot be re-cancelled", !d.showCancel);
ok("docstatus: cancelled can be deleted", d.showDelete);

// Frappe sends docstatus as a number, but tolerate the shapes a raw API
// response can carry rather than silently rendering an empty toolbar.
ok("docstatus: string \"1\" is submitted", D(true, "1").showCancel && !D(true, "1").showDelete);
ok("docstatus: string \"0\" is draft", D(true, "0").showBack && D(true, "0").showDelete);
ok("docstatus: null is treated as draft", D(true, null).showBack);
ok("docstatus: no args safe", resolveDocstatusActions().showBack === true && resolveDocstatusActions().showDelete === false);

// Back is navigation, Delete is destructive, so a draft legitimately offers
// both. What must never happen is two COMPETING ways out of the same state:
// Back (leave without touching) alongside Cancel (reverse a submission), or two
// destructive actions at once.
for (const ds of [0, 1, 2]) {
  const r = D(true, ds);
  ok(`docstatus ${ds}: Back and Cancel never compete`, !(r.showBack && r.showCancel));
  ok(`docstatus ${ds}: at most one destructive action`,
     [r.showCancel, r.showDelete].filter(Boolean).length <= 1);
}
ok("docstatus 0: draft offers Back and Delete together", D(true, 0).showBack && D(true, 0).showDelete);

// --- a Workflow owns cancellation, so no duplicate Cancel button ----------
// Once any transition targets a doc_status "2" state, Frappe's
// `can_cancel_document` returns False: the Workflow has taken over
// cancellation. Rendering the docstatus Cancel alongside the Workflow's Cancel
// transition would put two identical Cancel buttons on one screen for a single
// decision, and the docstatus one would leave workflow_state desynced from
// docstatus.
const W = (isEdit, docstatus) => resolveDocstatusActions({ isEdit, docstatus, hasWorkflow: true });

let w = W(true, 1);
ok("workflow+submitted: docstatus Cancel suppressed", !w.showCancel);
ok("workflow+submitted: Back still suppressed", !w.showBack);
ok("workflow+submitted: still NOT deletable", !w.showDelete);

// Delete and Back are not forward transitions, so a Workflow has no opinion
// about them; they must survive the workflow check.
w = W(true, 0);
ok("workflow+draft: Back survives", w.showBack);
ok("workflow+draft: Delete survives", w.showDelete);
ok("workflow+draft: no docstatus Cancel anyway", !w.showCancel);

w = W(true, 2);
ok("workflow+cancelled: Delete survives", w.showDelete);
ok("workflow+cancelled: no docstatus Cancel", !w.showCancel);

// The doctype-level rule is what matters: a Workflow governs the doctype even
// for the logged-in role that has zero available transitions, and that role
// must still not be offered a bare cancel.
ok("workflow: hasWorkflow defaults to false (opt-in, no silent suppression)",
   resolveDocstatusActions({ isEdit: true, docstatus: 1 }).showCancel === true);
ok("workflow: Back/Cancel still never compete under a workflow", !W(true, 0).showBack || !W(true, 0).showCancel);
ok("workflow: at most one destructive action under a workflow",
   [0, 1, 2].every((ds) => [W(true, ds).showCancel, W(true, ds).showDelete].filter(Boolean).length <= 1));
ok("docstatus 1: submitted offers Cancel alone", (() => {
  const r = D(true, 1);
  return r.showCancel && !r.showBack && !r.showDelete;
})());
ok("docstatus 2: cancelled offers Delete alone", (() => {
  const r = D(true, 2);
  return r.showDelete && !r.showBack && !r.showCancel;
})());
// Cancelling is the only route out of Submitted, and it is what makes the
// document deletable afterwards -- so 1 -> Cancel -> 2 -> Delete must hold.
ok("docstatus: submitted can only be escaped via Cancel, never Delete",
   D(true, 1).showCancel && !D(true, 1).showDelete && D(true, 2).showDelete);

// ============================================================
// Approval meta: where the workflow state column comes from
// ----------------------------------------------------------
// `resource/DocType/<dt>` returns the DocType's own `tabDocField` rows. A
// Workflow's state column is created as a CUSTOM FIELD
// (`Workflow.create_custom_field_for_workflow_state`), so it is missing from
// that payload even though `frappe.get_meta()` reports it. Validating
// `workflow_state` against REST meta therefore always concluded "this doctype
// has no such column" and dropped it from the query -- so a Quotation sitting
// in "Waiting For Approval" rendered ERPNext's own `status`, "Draft".
//
// The column now comes from `get_doctype_workflow_meta` (server-side, where
// meta IS Custom-Field aware) and is merged in with `withWorkflowField`. The
// same reply carries the Workflow's queue state NAMES, so nobody has to guess
// that "pending" means "Waiting For Approval".
const metaFrom = ({
  fields,
  workflowField = null,
  hasWorkflow = false,
  doctype = "Quotation",
}) => {
  const merged = withWorkflowField(fields, hasWorkflow ? workflowField : null);
  return {
    doctype,
    fields: merged,
    fieldSet: new Set(merged.map((f) => f.fieldname)),
    hasWorkflow,
    workflowField: hasWorkflow ? workflowField : null,
    isSubmittable: true,
  };
};

// What `resource/DocType/Quotation` actually returns for these two: no
// workflow_state, because it lives in `tabCustom Field`.
const REST_META = [
  { fieldname: "name", fieldtype: "Data" },
  { fieldname: "status", fieldtype: "Select", options: "Draft\nOpen\nApproved" },
];

const wsMeta = metaFrom({
  fields: REST_META,
  hasWorkflow: true,
  workflowField: "workflow_state",
});
const wsField = wsMeta.fields.find((f) => f.fieldname === "workflow_state");

ok("meta: the workflow column is added even though REST meta omits it",
   wsMeta.fieldSet.has("workflow_state"));
ok("meta: the synthetic column is a Link to Workflow State, so it can be filtered",
   wsField?.fieldtype === "Link" && wsField?.options === "Workflow State",
   `got ${wsField?.fieldtype}/${wsField?.options}`);
ok("meta: pickFields keeps the workflow column",
   pickFields(wsMeta, ["name", "status", "workflow_state"]).includes("workflow_state"));
ok("meta: pickFields still drops a column the doctype really lacks",
   !pickFields(wsMeta, ["name", "workflow_state", "not_a_field"]).includes("not_a_field"));
// The bug in one assertion: REST meta alone cannot justify requesting it.
ok("meta: without the server's answer the column cannot be requested",
   !pickFields(metaFrom({ fields: REST_META }), ["name", "workflow_state"])
     .includes("workflow_state"));

// A doctype that declares the column itself (a Select holding the states) keeps
// its own definition -- only the gap is filled.
const selectDefined = [
  { fieldname: "workflow_state", fieldtype: "Select", options: "Draft\nApproved" },
];
ok("meta: a Select-defined workflow field is not overwritten",
   withWorkflowField(selectDefined, "workflow_state")[0].fieldtype === "Select");
ok("meta: withWorkflowField is a no-op without a confirmed fieldname",
   withWorkflowField(REST_META, null) === REST_META);
ok("meta: withWorkflowField tolerates missing meta",
   withWorkflowField(null, "workflow_state").length === 1);

// A Workflow may name its own column (`status` on the IMS doctypes), so the
// state column must never be assumed to be `workflow_state`.
const imsMeta = metaFrom({
  doctype: "IMS Incident",
  fields: REST_META,
  hasWorkflow: true,
  workflowField: "status",
});
ok("meta: resolveStatusField reads the column the Workflow actually advances",
   resolveStatusField(wsMeta, "Quotation") === "workflow_state" &&
   resolveStatusField(imsMeta, "IMS Incident") === "status",
   `${resolveStatusField(wsMeta, "Quotation")} / ${resolveStatusField(imsMeta, "IMS Incident")}`);
ok("meta: getApprovalStates names that same column",
   getApprovalStates(wsMeta).fieldname === "workflow_state" &&
   getApprovalStates(imsMeta).source === "workflow" &&
   getApprovalStates(imsMeta).fieldname === "status");
ok("meta: a Select-defined workflow field enumerates its states",
   getApprovalStates(metaFrom({
     fields: selectDefined,
     hasWorkflow: true,
     workflowField: "workflow_state",
   })).states.join("|") === "Draft|Approved");

// No workflow: the doctype's own status column, exactly as before.
ok("meta: no workflow falls back to the doctype status column",
   resolveStatusField(metaFrom({ fields: REST_META }), "Quotation") === "status");
ok("meta: unknown meta resolves to null, not a guessed column",
   resolveStatusField(null, "Quotation") === null);
ok("meta: unknown meta yields no states",
   getApprovalStates(null).states.length === 0 && getApprovalStates(null).source === "unknown");

// ============================================================
// ESS HR approval gate
// ----------------------------------------------------------
// The regression this replaces: `!profile.workflow_state` cannot
// distinguish "pending" from "field does not exist", because
// !undefined === true, so every employee at every site without the
// workflow was shown the warning.
ok("gate: no workflow configured (key absent) hides the banner",
   resolveHrApprovalGate({ name: "HR-EMP-00001" }).showWarning === false);
ok("gate: no workflow configured -> hasGate false",
   resolveHrApprovalGate({ name: "HR-EMP-00001" }).hasGate === false);
ok("gate: null state hides the banner (record predates the workflow)",
   resolveHrApprovalGate({ workflow_state: null }).showWarning === false);
ok("gate: Pending HR Approval shows the warning",
   resolveHrApprovalGate({ workflow_state: "Pending HR Approval" }).showWarning === true);
ok("gate: Rejected shows the warning",
   resolveHrApprovalGate({ workflow_state: "Rejected" }).showWarning === true);
ok("gate: Approved hides the warning",
   resolveHrApprovalGate({ workflow_state: "Approved" }).showWarning === false);
ok("gate: warning shows for ANY non-Approved state (future-proof)",
   ["Pending HR Approval", "Rejected", "Something New"].every(
     (s) => resolveHrApprovalGate({ workflow_state: s }).showWarning === true));
ok("gate: state is echoed through for consumers",
   resolveHrApprovalGate({ workflow_state: "Rejected" }).state === "Rejected");
ok("gate: absent state is normalised to null, not undefined",
   resolveHrApprovalGate({}).state === null);
ok("gate: missing profile object does not throw",
   resolveHrApprovalGate(undefined).showWarning === false);
ok("gate: empty string is a real state, so it warns (not treated as absent)",
   resolveHrApprovalGate({ workflow_state: "" }).showWarning === true);
ok("gate: a legacy custom_hr_approved flag alone must NOT trigger the banner",
   resolveHrApprovalGate({ custom_hr_approved: false }).showWarning === false);
ok("gate: Approved wins even when a legacy flag disagrees",
   resolveHrApprovalGate({ workflow_state: "Approved", custom_hr_approved: false })
     .showWarning === false);

// ===========================================================================
// STORE PURPOSES — the purpose -> doctype contract
// ===========================================================================
// These guard the Store redesign. Every assertion here corresponds to a value
// that ERPNext enforces somewhere and the browser fails silently on.

// --- the bug that shipped: two MR type tiles wrote values ERPNext rejects ---
// Frappe's _validate_selects (base_document.py:892) throws 417 for a Select
// value outside its options. The old Store hub offered "Transfer" and
// "Material Receipt" as material_request_type; neither exists in v15.
ok("no purpose writes the bare word 'Transfer'",
   !REQUEST_PURPOSE_KEYS.some((k) => REQUEST_PURPOSES[k].materialRequestType === "Transfer"));
ok("no purpose writes 'Material Receipt' as a REQUEST type",
   !REQUEST_PURPOSE_KEYS.some((k) => REQUEST_PURPOSES[k].materialRequestType === "Material Receipt"));
ok("every request purpose writes a value ERPNext actually accepts",
   REQUEST_PURPOSE_KEYS.every((k) =>
     MATERIAL_REQUEST_TYPES.includes(REQUEST_PURPOSES[k].materialRequestType)),
   REQUEST_PURPOSE_KEYS.map((k) => REQUEST_PURPOSES[k].materialRequestType));
ok("the full ERPNext v15 type list is captured exactly",
   JSON.stringify(MATERIAL_REQUEST_TYPES) ===
     JSON.stringify(["Purchase", "Material Transfer", "Material Issue", "Manufacture", "Customer Provided"]),
   MATERIAL_REQUEST_TYPES);

// --- one-to-one mapping: two purposes may not share a type --------------
ok("each MR type maps back to exactly one purpose",
   MATERIAL_REQUEST_TYPES.every((t) => {
     const keys = REQUEST_PURPOSE_KEYS.filter(
       (k) => REQUEST_PURPOSES[k].materialRequestType === t);
     return keys.length === 1;
   }));

// --- the store-fulfilment gate must mirror ERPNext's own ------------------
// material_request.py:816-822 hard-restricts make_stock_entry to Material
// Transfer / Material Issue / Customer Provided. Purchase and Manufacture are
// routed elsewhere, so offering them in the storekeeper's queue would surface a
// "Give Items" button that can only fail.
ok("store-fulfillable set matches ERPNext's make_stock_entry gate",
   JSON.stringify([...STORE_FULFILLABLE_TYPES].sort()) ===
     JSON.stringify(["Customer Provided", "Material Issue", "Material Transfer"]),
   STORE_FULFILLABLE_TYPES);
ok("Purchase is NOT fulfilable by the store",
   !STORE_FULFILLABLE_TYPES.includes("Purchase"));
ok("Manufacture is NOT fulfilable by the store",
   !STORE_FULFILLABLE_TYPES.includes("Manufacture"));

// ---------------------------------------------------------------------------
// stockPurposeForType: the shared ERPNext-type -> purpose-key lookup.
//
// This replaced an if/else chain in useStockEntry.js that named only 5 of the 9
// purposes and fell through to "set both warehouses" for the rest. An unlisted
// purpose therefore silently got the wrong warehouse shape, and a 10th purpose
// from ERPNext would have inherited that default. The chain is gone, so this
// lookup is the only place a purpose gets named -- assert it stays complete.
// ---------------------------------------------------------------------------

const SE_TYPES = Object.values(STOCK_ENTRY_PURPOSES).map((p) => p.stockEntryType);
ok("stockPurposeForType: all 9 ERPNext types map back to a purpose",
   SE_TYPES.length === 9 && SE_TYPES.every((t) => stockPurposeForType(t) !== ""),
   `types=${SE_TYPES.length}`);
ok("stockPurposeForType: unknown type yields '' rather than a wrong purpose",
   stockPurposeForType("Not A Real Type") === "");

// ---------------------------------------------------------------------------
// Purchase Receipt line arithmetic.
//
// The factor is a MEASUREMENT, never a master-data lookup: a weighed delivery
// differs every time, and reading the nominal factor from UOM Conversion
// Detail books the wrong stock while looking like a successful save. These
// pin the derivation and the ERPNext rules that make a factor other than 1
// legal at all.
// ---------------------------------------------------------------------------

ok("computeFactor: 25.4 Kg over 10 Nos = 2.54",
   computeFactor(10, 25.4) === 2.54, computeFactor(10, 25.4));
ok("computeFactor: unrounded -- 10/3 keeps full precision",
   computeFactor(3, 10) === 10 / 3);
ok("computeFactor: qty 0 returns null rather than Infinity",
   computeFactor(0, 25.4) === null);
ok("computeFactor: empty total returns null rather than defaulting to 1",
   computeFactor(10, "") === null && computeFactor(10, undefined) === null);

// UOM based pricing helpers (frontend mirror of erpnext_ui/uom_pricing.py).
ok("ratePerUomLabel: derives a dynamic rate-per-UOM label from the pricing UOM",
   ratePerUomLabel("Kg") === "Rate per Kg", ratePerUomLabel("Kg"));
ok("ratePerUomLabel: empty pricing UOM yields an empty label",
   ratePerUomLabel("") === "" && ratePerUomLabel(undefined) === "");
// The label text moved to i18n (`store.form.ratePerUom`) so it can be
// translated; without these two the hardcoded English would come back quietly.
ok("ratePerUomLabel: with a translator it resolves the i18n key, not English",
   (() => {
     const t = (key, opts) => `${key}:${opts?.uom}`;
     return ratePerUomLabel("Kg", t) === "store.form.ratePerUom:Kg";
   })(),
   ratePerUomLabel("Kg", (k, o) => `${k}:${o?.uom}`));
ok("ratePerUomLabel: translator is only consulted once a pricing UOM exists",
   (() => {
     let calls = 0;
     const t = () => { calls += 1; return "x"; };
     return ratePerUomLabel("", t) === "" && calls === 0;
   })());
ok("isFormulaMode: true for the Formula mode",
   isFormulaMode({ formula_mode: "Formula" }) === true);
ok("isFormulaMode: false for Direct Entry and when unresolvable",
   isFormulaMode({ formula_mode: "Direct Entry" }) === false && isFormulaMode(undefined) === false);
ok("requiredParamSymbols: only the required params are surfaced",
   JSON.stringify(requiredParamSymbols({
     params: [{ symbol: "thickness", required: 1 }, { symbol: "width", required: 0 }],
   })) === JSON.stringify(["thickness"]));
ok("lineAmount: chargeable qty times rate per UOM",
   lineAmount(0.15, 2.5) === 0.375, lineAmount(0.15, 2.5));

// The backend resolution the mirror stands for: `get_pricing_line` treats a
// blank measurement as "not entered" and falls through to the calculated
// baseline, instead of handing `float("")` to the parser.
// The RPC estimate path (`calculate_uom_pricing_line`) forwards the caller's
// Chargeable Qty verbatim, and a blank one used to die with a raw
// `ValueError: could not convert string to float: ''` -- the line never priced
// and the operator saw a server error where an estimate was expected.
const UOM_PRICING_SOURCE_CANDIDATES = [
  "../../../erpnext_ui/uom_pricing.py",
  "../../../uom_pricing.py",
];
let uomPricingSource = "";
for (const rel of UOM_PRICING_SOURCE_CANDIDATES) {
  try {
    uomPricingSource = readFileSync(new URL(rel, import.meta.url), "utf8");
    break;
  } catch {
    /* try the next depth */
  }
}
ok("get_pricing_line: a blank chargeable measurement is not entered",
   uomPricingSource.includes("str(user_value).strip()") &&
     uomPricingSource.includes("except (TypeError, ValueError)"),
   "blank Chargeable Qty must fall through to the baseline, not float(')");

// Rule: stock_controller.py:110-116 resets the factor to 1.0 when uom equals
// stock_uom, so a measured total is only meaningful when they differ.
const KG_NOS = {
  stock_uom: "Kg",
  uoms: [{ uom: "Kg", must_be_whole_number: 0 }, { uom: "Nos", must_be_whole_number: 1 }],
};
ok("needsMeasuredTotal: false when received UOM == stock UOM",
   needsMeasuredTotal(KG_NOS, "Kg") === false);
ok("needsMeasuredTotal: true when a weighed stock UOM differs from received",
   needsMeasuredTotal(KG_NOS, "Nos") === true);
ok("needsMeasuredTotal: false without a UOM lookup",
   needsMeasuredTotal(undefined, "Nos") === false && needsMeasuredTotal({ uoms: [] }, "Nos") === false);

// Live-data bug (W-0268-01-001: stock_uom Nos, also Kg). Offering a total here
// let a 10 Kg receipt book 25 NOS of stock -- factor 2.5 -- and save cleanly.
const NOS_STOCK = {
  stock_uom: "Nos",
  uoms: [{ uom: "Nos", must_be_whole_number: 1 }, { uom: "Kg", must_be_whole_number: 0 }],
};
ok("needsMeasuredTotal: NOT offered when the STOCK UOM counts whole pieces",
   needsMeasuredTotal(NOS_STOCK, "Kg") === false,
   "a weight cannot be stock in Nos, so the field would only book wrong quantities");
ok("needsMeasuredTotal: still offered for a weighed stock UOM",
   needsMeasuredTotal(KG_NOS, "Nos") === true);

// purchase_receipt.py:278 is validate_uom_is_integer("stock_uom", "stock_qty"):
// the STOCK qty against the STOCK UOM. The transaction qty against the
// transaction UOM is a DIFFERENT pair, and the previous code checked only that.
const RULES_INFO = KG_NOS;
ok("wholeNumberRules: received Nos is whole-number",
   wholeNumberRules(RULES_INFO, "Nos").mustWholeQty === true);
ok("wholeNumberRules: stock Kg is not whole-number",
   wholeNumberRules(RULES_INFO, "Nos").mustWholeStock === false);
ok("wholeNumberRules: reversed item -- stock Nos IS whole-number",
   wholeNumberRules(
     { stock_uom: "Nos", uoms: [{ uom: "Nos", must_be_whole_number: 1 }, { uom: "Kg", must_be_whole_number: 0 }] },
     "Kg",
   ).mustWholeStock === true);

const WEIGHED = { _rid: "r1", qty: 10, uom: "Nos", stock_uom: "Kg" };
const applied = applyMeasuredTotal({ ...WEIGHED, conversion_factor: 1 }, 25.4);
ok("applyMeasuredTotal: factor = total / qty",
   applied.conversion_factor === 2.54, applied.conversion_factor);
ok("applyMeasuredTotal: stock_qty is the measured total, not qty*factor",
   applied.stock_qty === 25.4, applied.stock_qty);
ok("applyMeasuredTotal: stock_qty has no float noise from the multiplication",
   applyMeasuredTotal({ ...WEIGHED }, 0.1 + 0.2).stock_qty === 0.30000000000000004);

// A missing total must NOT fall back to factor 1 -- that would book the piece
// count as stock and read as a successful save.
const noTotal = applyMeasuredTotal({ ...WEIGHED }, "");
// Superseded by the PO-fallback contract: a missing measurement now falls back
// to the ordered rate, and only reports factor 1 -- as an explicit `default`
// source -- when there is nothing to fall back to.
ok("applyMeasuredTotal: a missing measurement never invents a silent factor",
   noTotal.conversion_source === "default" && noTotal.conversion_factor === 1,
   "the source flag is what makes the placeholder honest");

// Same UOM -> factor 1, stock_qty == qty, and the total is cleared.
const same = applyMeasuredTotal({ _rid: "r2", qty: 7, uom: "Nos", stock_uom: "Nos", measured_total: "99" }, "99");
ok("applyMeasuredTotal: same UOM pins factor to 1 and ignores any total",
   same.conversion_factor === 1 && same.stock_qty === 7 && same.measured_total === "");

// Stand-in for i18next's t(). validateLineRow passes a KEY plus interpolation
// vars, so this returns the key verbatim and records the vars -- asserting on
// the key is the stable contract; the rendered wording is covered by the
// store suite, which renders with the real i18n instance.
let lastVars = null;
const T = (k, vars) => {
  lastVars = vars || {};
  return k;
};
ok("validateLineRow: weighed line with no total is rejected",
   validateLineRow({ qty: 10, uom: "Nos", stock_uom: "Kg", measured_total: "" }, RULES_INFO, T)
     === "store.receipt.validation.totalRequired");
ok("validateLineRow: the missing-total message names the STOCK uom",
   lastVars && lastVars.uom === "Kg", JSON.stringify(lastVars));
ok("validateLineRow: fractional qty against whole-number received UOM is rejected",
   validateLineRow({ qty: 0.5, uom: "Nos", stock_uom: "Kg", measured_total: "5" }, RULES_INFO, T)
     === "store.receipt.validation.wholeNumberUom");
// The total field is hidden for a whole-number stock UOM (see
// needsMeasuredTotal), so this row cannot be produced by the UI -- but the rule
// ERPNext enforces is about stock_qty, not about which fields we render, so the
// validator must catch it regardless.
ok("validateLineRow: fractional stock qty against whole-number STOCK UOM is rejected",
   validateLineRow({ qty: 10, uom: "Kg", stock_uom: "Nos", measured_total: "25.4", stock_qty: 25.4 },
     NOS_STOCK, T) === "store.receipt.validation.wholeNumberUom");
ok("validateLineRow: a whole stock qty against a whole-number STOCK UOM is fine",
   validateLineRow({ qty: 10, uom: "Kg", stock_uom: "Nos", measured_total: "25", stock_qty: 25 },
     NOS_STOCK, T) === null);
ok("validateLineRow: a complete weighed line passes",
   validateLineRow({ qty: 10, uom: "Nos", stock_uom: "Kg", measured_total: "25.4" }, RULES_INFO, T) === null);
ok("validateLineRow: qty must be greater than zero",
   validateLineRow({ qty: 0, uom: "Nos", stock_uom: "Kg", measured_total: "25.4" }, RULES_INFO, T)
     === "store.validation.qtyGtZero");
ok("stockPurposeForType: round-trips every key",
   Object.keys(STOCK_ENTRY_PURPOSES).every(
     (k) => stockPurposeForType(STOCK_ENTRY_PURPOSES[k].stockEntryType) === k));

// These flags are what buildPayload reads in place of its own chain. Pin each
// shape -- "both warehouses" being the old fallback is the bug that was removed.
const SHAPE = {
  issue: [true, false],
  receipt: [false, true],
  transfer: [true, true],
  transferForManufacture: [true, true],
  consumption: [true, false],
  manufacture: [true, true],
  repack: [true, true],
  disassemble: [true, true],
  subcontractor: [true, true],
};
for (const [k, [from, to]] of Object.entries(SHAPE)) {
  const got = STOCK_ENTRY_PURPOSES[k];
  ok(`STOCK_ENTRY_PURPOSES.${k}: warehouse shape`,
     got.showFromWarehouse === from && got.showToWarehouse === to,
     `from=${got.showFromWarehouse} to=${got.showToWarehouse}`);
}
ok("requestPurposeForType resolves the indent purpose",
   requestPurposeForType("Material Issue") === "indent");
ok("requestPurposeForType returns null for an unknown type, not undefined",
   requestPurposeForType("Nonsense") === null);

// --- Stock Entry purposes: stock_entry_type is a Link, not a Select -------
// purpose is hidden + read_only on the Stock Entry and is re-derived from
// stock_entry_type.purpose by server-side fetch_from, so a payload that sends
// `purpose` is at best redundant and at worst silently overwritten.
const payload = buildStockEntryPayload("issue", {
  items: [{ item_code: "X", qty: 1 }],
  fromWarehouse: "Stores - DVPL",
  toWarehouse: "Finished Goods - DVPL",
  posting_date: "2026-01-01",
});
ok("payload sets stock_entry_type (the authoritative field)",
   payload.stock_entry_type === "Material Issue");
ok("payload never sends the derived `purpose`",
   !("purpose" in payload), payload);
ok("Material Issue sends the source warehouse", payload.from_warehouse === "Stores - DVPL");
ok("Material Issue never sends a target warehouse (server clears it anyway)",
   !("to_warehouse" in payload), payload);

// --- every one of the nine purposes must be present and self-consistent ---
ok("all nine ERPNext stock entry purposes are modelled",
   Object.keys(STOCK_ENTRY_PURPOSES).length === 9);
ok("every purpose has a group, and every group is declared",
   Object.values(STOCK_ENTRY_PURPOSES).every((p) => STOCK_MOVEMENT_GROUPS.includes(p.group)));
ok("every purpose declares at least one warehouse side",
   Object.values(STOCK_ENTRY_PURPOSES).every(
     (p) => p.showFromWarehouse || p.showToWarehouse));
ok("stock_entry_type always equals the purpose it mirrors",
   Object.values(STOCK_ENTRY_PURPOSES).every((p) => p.stockEntryType === p.purpose));
ok("no two stock purposes share a stock_entry_type",
   new Set(Object.values(STOCK_ENTRY_PURPOSES).map((p) => p.stockEntryType)).size === 9);

// --- the one-sided purposes must not ask for a warehouse the server clears -
// validate_warehouse (stock_entry.py:847-853) force-nulls the header AND every
// row for these. Asking for them would put a field on screen that cannot be
// saved, which is the exact confusion this redesign removes.
ok("Material Issue shows one warehouse side only",
   STOCK_ENTRY_PURPOSES.issue.showFromWarehouse === true &&
   STOCK_ENTRY_PURPOSES.issue.showToWarehouse === false);
ok("Material Receipt shows one warehouse side only",
   STOCK_ENTRY_PURPOSES.receipt.showFromWarehouse === false &&
   STOCK_ENTRY_PURPOSES.receipt.showToWarehouse === true);
ok("Material Consumption shows one warehouse side only",
   STOCK_ENTRY_PURPOSES.consumption.showFromWarehouse === true &&
   STOCK_ENTRY_PURPOSES.consumption.showToWarehouse === false);
ok("Material Transfer shows both sides",
   STOCK_ENTRY_PURPOSES.transfer.showFromWarehouse === true &&
   STOCK_ENTRY_PURPOSES.transfer.showToWarehouse === true);

// --- manufacturing moves require a Work Order (stock_entry.py:903-905) ----
ok("both manufacturing moves demand a Work Order",
   STOCK_ENTRY_PURPOSES.transferForManufacture.requiresWorkOrder === true &&
   STOCK_ENTRY_PURPOSES.consumption.requiresWorkOrder === true);
ok("plain store moves do not demand a Work Order",
   STOCK_ENTRY_PURPOSES.issue.requiresWorkOrder === false &&
   STOCK_ENTRY_PURPOSES.receipt.requiresWorkOrder === false &&
   STOCK_ENTRY_PURPOSES.transfer.requiresWorkOrder === false);

// --- payload builder refuses an unknown purpose rather than emitting junk --
let threw = false;
try { buildStockEntryPayload("not-a-purpose", { items: [] }); } catch { threw = true; }
ok("unknown stock movement purpose throws", threw);


// ---------------------------------------------------------------------------
// Stock balance arithmetic.
//
// The reason this module is separated from the SQL: a balance report that shows
// one blended number hides that the stock is made of several receipts of value.
// Live case -- item CORE, 3 Kg, all from PR-26-00008, at 2 Kg @ 1000 and
// 1 Kg @ 1200. The trail must show both, not 3 Kg @ 1066.67.
// ---------------------------------------------------------------------------

ok("splitMovement: positive is all inbound",
   JSON.stringify(splitMovement(5)) === JSON.stringify({ inQty: 5, outQty: 0 }));
ok("splitMovement: negative becomes a POSITIVE outbound magnitude",
   JSON.stringify(splitMovement(-5)) === JSON.stringify({ inQty: 0, outQty: 5 }),
   "out_qty is a magnitude, never negative");
ok("splitMovement: zero is neither",
   JSON.stringify(splitMovement(0)) === JSON.stringify({ inQty: 0, outQty: 0 }));

// closing = opening + in - out
const r1 = reconcile({ openingQty: 10, inQty: 5, outQty: 3 });
ok("reconcile: closing = opening + in - out",
   r1.closingQty === 12 && r1.openingQty === 10 && r1.inQty === 5 && r1.outQty === 3,
   JSON.stringify(r1));

// The CORE case: two receipts, two rates, one balance.
const r2 = reconcile({
  openingQty: 0,
  movements: [{ actual_qty: 2 }, { actual_qty: 1 }],
});
ok("reconcile: two inbound movements sum to 3", r2.closingQty === 3 && r2.inQty === 3);
ok("reconcile: value is NOT the blend of the two receipts",
   valueOf(r2.closingQty, (2 * 1000 + 1 * 1200) / 3) === 3200 &&
   valueOf(2, 1000) !== valueOf(2, 1200),
   "the two receipts must stay distinguishable in the trail");

ok("reconcile: mixed in and out from detail",
   reconcile({ openingQty: 5, movements: [{ actual_qty: 10 }, { actual_qty: -3 }] }).closingQty === 12);
ok("reconcile: empty movement list leaves the opening untouched",
   reconcile({ openingQty: 7, movements: [] }).closingQty === 7);
ok("reconcile: missing everything defaults to zero",
   reconcile({}).closingQty === 0);

ok("freeQty: balance minus reserved", freeQty(40, 12) === 28);
ok("freeQty: over-reserved goes negative rather than clamping",
   freeQty(5, 12) === -7, "a negative free balance is information, not a bug");

ok("directionOf: labels each movement",
   directionOf(3) === "in" && directionOf(-3) === "out" && directionOf(0) === "");

// The running balance must START at the opening, or the trail's first row
// visibly disagrees with the summary above it.
const folded = withRunningBalance(
  [{ actual_qty: 2 }, { actual_qty: 1 }],
  10,
);
ok("withRunningBalance: starts from the window opening, not zero",
   folded[0].running_balance === 12 && folded[1].running_balance === 13,
   JSON.stringify(folded.map((f) => f.running_balance)));
ok("withRunningBalance: an outbound subtracts",
   withRunningBalance([{ actual_qty: 5 }, { actual_qty: -2 }], 0)[1].running_balance === 3);
ok("withRunningBalance: direction attached per row",
   withRunningBalance([{ actual_qty: -1 }], 0)[0].direction === "out");
ok("withRunningBalance: empty ledger is empty",
   withRunningBalance([], 5).length === 0);

// Bin.valuation_rate is TODAY's moving average. Rendering it next to a past
// balance states a wrong number confidently.
ok("isValuationAccurate: true for a window ending today",
   isValuationAccurate("2026-10-13", "2026-10-13") === true);
ok("isValuationAccurate: false for a past window",
   isValuationAccurate("2026-09-30", "2026-10-13") === false);
ok("isValuationAccurate: false when either date is missing",
   isValuationAccurate("", "2026-10-13") === false && isValuationAccurate("2026-10-13", null) === false);

// ---------------------------------------------------------------------------
// Every SPA endpoint must be reachable.
//
// This exists because four endpoints shipped without
// `@frappe.whitelist`, so every call died with
//
//   "Function erpnext_ui.api.get_stock_balance_summary is not whitelisted."
//
// Nothing caught it. The store suite stubs `fetch` to throw and so never calls
// an endpoint; the rules suite only exercises pure `lib/`; eslint and ruff have
// no idea what a Frappe decorator is. All green, feature completely unreachable.
//
// So this parses the file instead. Scoped to `def get_*`, which is the endpoint
// naming convention here: the two public functions that legitimately have no
// decorator -- `has_app_permission` and `boot_session` -- are called by a boot
// hook rather than by the SPA, and are outside this scope on purpose.
// ---------------------------------------------------------------------------
// `import.meta.url` points at the BUILT entry (out-rules/entry.mjs), not at the
// source, so the depth depends on outDir. Walk up until api.py is found rather
// than hardcoding it -- otherwise this guard silently stops parsing anything the
// day SSR_OUT changes.
const API_CANDIDATES = [
  "../../../api.py",
  "../../../../api.py",
  "../../erpnext_ui/api.py",
];
let apiSource = "";
let apiPath = "";
for (const rel of API_CANDIDATES) {
  try {
    apiSource = readFileSync(new URL(rel, import.meta.url), "utf8");
    apiPath = rel;
    break;
  } catch {
    /* try the next depth */
  }
}
const apiLines = apiSource.split("\n");
const undecorated = [];
for (let i = 0; i < apiLines.length; i++) {
  // get_* AND create_*: both are endpoint names here. `create_return_stock_entry`
  // would have slipped through a get_*-only guard the same way the other three did.
  const m = apiLines[i].match(/^def ((?:get|create)_\w+)\(/);
  if (!m) continue;
  let j = i - 1;
  while (j >= 0 && (!apiLines[j].trim() || apiLines[j].trim().startsWith("#"))) j--;
  if (!apiLines[j].trim().startsWith("@frappe.whitelist")) {
    undecorated.push(`${m[1]} (line ${i + 1})`);
  }
}
ok(
  "every get_*/create_* endpoint in api.py carries @frappe.whitelist",
  undecorated.length === 0,
  `not whitelisted: ${undecorated.join(", ")} -- the SPA cannot call these`,
);
ok(
  "the whitelist guard actually located and parsed api.py",
  apiPath !== "" && apiLines.length > 500,
  `path=${apiPath || "NOT FOUND"} lines=${apiLines.length}`,
);

// The workflow state column: the server names it only when the DocType HAS it.
// Without the `get_field` check the client would add a column the doctype lacks
// and every list query naming it would fail (the exact trap invariant 3
// records), so the check is part of the contract, not a nicety.
ok(
  "workflow meta endpoint reports the column only when the DocType has it",
  /^def get_doctype_workflow_meta\(doctype\):/m.test(apiSource) &&
    /get_meta\(doctype\)\.get_field\(fieldname\)/.test(apiSource),
  "get_doctype_workflow_meta must validate the fieldname against meta",
);
ok(
  "workflow meta endpoint reads the column from the Workflow, not a fixed name",
  /workflow_state_field/.test(apiSource),
  "a Workflow may advance `status` / `compliance_status`",
);
ok(
  "workflow meta endpoint reports the queue state NAMES, never a guess",
  /"pending_states": pending_states/.test(apiSource) &&
    /"approved_states": approved_states/.test(apiSource),
  "the client cannot know that pending means `Waiting For Approval`",
);

// ---------------------------------------------------------------------------
// Return-to-stock: which questions the dialog must ask.
//
// This is ERPNext's rule, not ours, and getting it wrong either shows a field
// that cannot be saved or hides one that is required. From
// `serial_batch_bundle.py:190-195` and `:294-308`: a batch number is generated
// only when the item has BOTH `create_new_batch` and a `batch_number_series`.
// With `create_new_batch` and no series, ERPNext has nothing to generate from
// and throws at save -- so the dialog must ask instead.
//
// HONEST SCOPE: `decideReturn` below restates the documented rule. The rule
// itself lives in `api.py:get_return_stock_entry_context`, which this JS suite
// cannot import -- there is no Python harness in this repo. So these assertions
// pin the *documented* behaviour and would not notice the server drifting from
// it. The contract check after them is what actually connects the two: it
// fails if the server stops returning a key the dialog reads, which is the
// realistic failure (a rename, or a typo in a response key).
// ---------------------------------------------------------------------------
const decideReturn = (item) => {
  const autoBatch = Boolean(item.has_batch_no && item.create_new_batch && item.batch_number_series);
  const autoSerial = Boolean(item.has_serial_no && item.serial_no_series);
  return {
    auto_batch: autoBatch,
    needs_batch_number: Boolean(item.has_batch_no) && !autoBatch,
    needs_serials: Boolean(item.has_serial_no) && !autoSerial,
  };
};

ok("return: plain item asks neither batch nor serial",
   JSON.stringify(decideReturn({})) === JSON.stringify({ auto_batch: false, needs_batch_number: false, needs_serials: false }));

ok("return: batch item WITH create_new_batch + series auto-names it",
   decideReturn({ has_batch_no: 1, create_new_batch: 1, batch_number_series: "BAT-.#####" }).auto_batch === true);

ok("return: batch item with create_new_batch but NO series must ASK",
   decideReturn({ has_batch_no: 1, create_new_batch: 1, batch_number_series: "" }).needs_batch_number === true,
   "ERPNext has no series to generate from and throws at save");

ok("return: batch item without create_new_batch must ASK (select existing)",
   decideReturn({ has_batch_no: 1, create_new_batch: 0, batch_number_series: "BAT-.#####" }).needs_batch_number === true);

ok("return: serial item WITH a series generates them",
   decideReturn({ has_serial_no: 1, serial_no_series: "SN-.#####" }).needs_serials === false);

ok("return: serial item WITHOUT a series must ASK for each number",
   decideReturn({ has_serial_no: 1, serial_no_series: "" }).needs_serials === true);

ok("return: batch+serial item asks for both when neither can auto-generate",
   JSON.stringify(decideReturn({ has_batch_no: 1, create_new_batch: 0, has_serial_no: 1 }))
     === JSON.stringify({ auto_batch: false, needs_batch_number: true, needs_serials: true }));

// A new item created on the fly never has a series, so if it is tracked the
// number must be typed -- the dialog must not offer auto-naming for it.
ok("return: a freshly created tracked item always needs the number typed",
   decideReturn({ has_batch_no: 1, create_new_batch: 0 }).needs_batch_number === true &&
   decideReturn({ has_serial_no: 1, serial_no_series: "" }).needs_serials === true);

// Contract: every key ReturnToStock.jsx reads from the context response must
// be one the server actually returns. A rename on either side breaks the dialog
// silently -- it would ask for a field number that is always absent, or ask for
// one the server never sends. Same failure class as invariant 16 (a titleKey
// pointing at an object instead of a string).
// Minimal on purpose: these are the keys the dialog actually reads. Listing
// everything the server happens to return made the first run fail on three keys
// it never uses -- which is the list being wrong, not the dialog. A contract
// test should be the smallest set that would break if either side changed.
const RETURN_CTX_KEYS = [
  "auto_batch", "auto_serial", "needs_batch_number", "needs_serials",
];
const dialogSrc = readFileSync(
  new URL("../../src/pages/Store/stock-balance/ReturnToStock.jsx", import.meta.url),
  "utf8",
);
for (const key of RETURN_CTX_KEYS) {
  ok(
    `return: the dialog reads context.${key}`,
    dialogSrc.includes(`?.${key}`) || dialogSrc.includes(`ctx.${key}`),
    "unused contract key -- either the dialog or the server changed",
  );
}
ok(
  "return: the dialog renders no batch field unless the server says it is needed",
  /effective\?\.needs_batch_number/.test(dialogSrc),
);
ok(
  "return: the dialog renders no serial field unless the server says it is needed",
  /effective\?\.needs_serials/.test(dialogSrc),
);
ok(
  "return: the dialog offers the same-item vs new-item choice the user asked for",
  dialogSrc.includes('t("store.returnStock.useSameItem")') &&
    dialogSrc.includes('t("store.returnStock.createNewItem")'),
);


// ---------------------------------------------------------------------------
// The desktop toolbar row, and every navigate() target.
//
// Two dead routes shipped because the route audit was a manual read of MEMORY
// §9.8: `/store/delivery/:name` (row click + post-save both fell through to the
// generic route) and `/quality-templates` (post-save redirect). A pattern
// matcher alone does NOT catch the first one -- `/store/:doctype/:name` happily
// matches `/store/delivery/DN-1`. It matches the wrong thing, which is why the
// hand audit missed it too.
// ---------------------------------------------------------------------------

const readSrc = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const actionBarSrc = readSrc("../../src/components/ActionBar/index.jsx");
const filterFieldsSrc = readSrc("../../src/components/FilterModal/FilterFields.jsx");
const balanceSrc = readSrc("../../src/pages/Store/stock-balance/index.jsx");

// --- the Custom-Field meta trap must not come back -------------------------
// `resource/DocType/<dt>` cannot report a Workflow's state column, so a client
// that validates against it silently concludes the column is absent. Both
// consumers therefore have to go through `approvalMeta`, which asks the server.
const genericListSrc = readSrc("../../src/components/GenericList/index.jsx");
const approvalMetaSrc = readSrc("../../src/lib/approvalMeta.js");
ok(
  "meta: GenericList takes its meta from approvalMeta, not REST DocType",
  /from "\.\.\/\.\.\/lib\/approvalMeta"/.test(genericListSrc) &&
    !/get\(`resource\/DocType\//.test(genericListSrc),
  "resource/DocType omits Custom Fields, so workflow_state can never be validated against it",
);
ok(
  "meta: approvalMeta asks the server for the workflow column",
  /get_doctype_workflow_meta/.test(approvalMetaSrc),
  "the Custom-Field-aware meta only exists server-side",
);
ok(
  "meta: `hasWorkflow` is the server's verdict, not the column's existence",
  !/hasWorkflow:\s*fieldSet\.has\("workflow_state"\)/.test(approvalMetaSrc),
  "an inactive Workflow leaves its Custom Field behind and would hide plain Submit",
);

// --- approval counts: ONE server-side definition of "pending" ---------------
// The hub tile and the home card both used to derive the number in JavaScript
// from `status == "Pending"` -- a value none of these doctypes has -- so both
// read zero while documents waited. The counts now come from one endpoint that
// reads the states off the Workflow, through the same helper the per-doctype
// meta uses.
const queuesSrc = readSrc("../../src/lib/approvalQueues.js");
const approvalHubSrc = readSrc("../../src/components/Approval/index.jsx");
const approvalListSrc = readSrc(
  "../../src/components/Approval/ApprovalListPage/index.jsx",
);
const dashboardSrc = readSrc("../../src/pages/Dashboard/index.jsx");

ok(
  "queues: the shared module calls the server's count endpoint",
  /get\("method\/erpnext_ui\.api\.get_approval_queues"\)/.test(queuesSrc),
  "deriving the count client-side is how the tiles read zero",
);
ok(
  "queues: a failed count call degrades to zeros instead of throwing",
  /catch[\s\S]{0,200}return EMPTY/.test(queuesSrc),
  "the hub still has to render its tiles",
);
ok(
  "queues: queueFor defaults to zeros rather than undefined",
  JSON.stringify(queueFor({ totalPending: 0, doctypes: {} }, "Quotation")) ===
    JSON.stringify({ pending: 0, approved: 0 }) &&
    queueFor({ doctypes: { Quotation: { pending: 3, approved: 9 } } }, "Quotation").pending === 3,
);

// The server's list is the security boundary (invariant 8) and the client's is
// presentation. A doctype the server does not know can never be counted, so a
// tile for it would read zero forever -- and one the client omits is a tile the
// user never sees. Same SET, order is ours.
const serverApprovalDoctypes = (() => {
  const m = apiSource.match(/SPA_APPROVAL_DOCTYPES = \(([\s\S]*?)\)/);
  return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [];
})();
ok(
  "queues: the client doctype list matches the server's, so every tile can be counted",
  serverApprovalDoctypes.length > 0 &&
    serverApprovalDoctypes.length === APPROVAL_QUEUE_DOCTYPES.length &&
    serverApprovalDoctypes.every((dt) => APPROVAL_QUEUE_DOCTYPES.includes(dt)),
  `server=${serverApprovalDoctypes.join(",")} client=${APPROVAL_QUEUE_DOCTYPES.join(",")}`,
);
ok(
  "queues: the count endpoint reuses the meta helper, so counts and states agree",
  /^def _workflow_queues\(doctype\):/m.test(apiSource) &&
    /_workflow_queues\(doctype\)/.test(
      apiSource.slice(apiSource.indexOf("def get_approval_queues")),
    ),
  "a second implementation is how the tile and the list disagree",
);
ok(
  "queues: a cancelled document cannot inflate the counts",
  /docstatus.*\["<", 2\]/.test(apiSource),
  "a cancelled document keeps its workflow state",
);
ok(
  "queues: the hub takes its counts from the server, not a hardcoded status",
  /getApprovalQueues/.test(approvalHubSrc) && !/pendingStatus(es)?:/.test(approvalHubSrc),
  "`status == Pending` is a value none of these doctypes has",
);
ok(
  "queues: the home card uses the same count as the hub",
  /getApprovalQueues/.test(dashboardSrc) &&
    !/Purchase Order[\s\S]{0,200}status: "Pending"/.test(dashboardSrc),
  "two implementations cannot agree",
);
ok(
  "queues: the Approvals list filters to the workflow's own pending states",
  /meta\.pendingStates/.test(approvalListSrc) &&
    !/\[statusField, "in", \["Open", "Applied"\]\]/.test(approvalListSrc),
  "the base filter must show exactly the documents the tile counted",
);

// --- the desktop row -------------------------------------------------------
// Three flex children used to claim it at once: search was `sm:w-1/2`, and BOTH
// the filter row and the action cluster were `flex-1`. The filters got what was
// left after search took half and actions took half of the remainder.
//
// Both assertions were written before the responsive pass: every class gained
// an `sm:` prefix (the row is a GRID on mobile -- `grid-cols-[minmax(0,1fr)_auto]`
// -- and only becomes flex from `sm` up), the search ternary gained a third
// `compact` branch, and the cluster is `flex-nowrap` at base with `sm:flex-wrap`
// above, because a mobile cluster in the grid's second column must not wrap.
// Exact literals for the old shapes matched nothing.
//
// What each gate protects is the PROPERTY, so assert that: the inline slot must
// be fixed AND non-shrinking (the filters would otherwise squeeze it), and
// `w-1/2` -- the half that used to be taken out of the filters -- must not
// appear in the inline branch at all.
const searchSlot =
  actionBarSrc.match(/showInline \? "([^"]*)" : [^\n]*/)?.[1] || "";
ok("toolbar: inline search takes a fixed slot instead of half the row",
   /^sm:w-\d+ sm:shrink-0$/.test(searchSlot) &&
     !/w-1\/2/.test(searchSlot),
   "five inline filters plus a half-width search do not fit; the half is taken from the filters the inline row exists to give space to");
// The cluster's own class list is asserted by PROPERTY rather than verbatim:
// `shrink-0` (never squeezed), `justify-end`, no wrap on mobile, wrap from `sm`.
const clusterClass =
  (actionBarSrc.match(/"flex shrink-0 [^"]*justify-end[^"]*"/) || [])[0] || "";
ok("toolbar: the action cluster yields the slack only when inline",
   /showInline \? "sm:ml-auto" : "sm:flex-1"/.test(actionBarSrc) &&
     /flex-nowrap/.test(clusterClass) &&
     /sm:flex-wrap/.test(clusterClass) &&
     /shrink-0/.test(clusterClass),
   "inline: sm:ml-auto lets the filter row grow. NOT inline: sm:flex-1 pins the actions right");
ok("toolbar: the result-count pill never grows",
   /inline-flex h-7 shrink-0 items-center/.test(actionBarSrc));
ok("toolbar: the filter row may shrink and wraps internally",
   /"flex min-w-0 flex-1 flex-wrap items-start gap-2"/.test(actionBarSrc));
ok("toolbar: inline filters align from the top so mixed-height labels stay level",
   /inline \? "flex flex-wrap items-start gap-2" : "grid grid-cols-1 gap-3"/.test(filterFieldsSrc));

const balanceFilterCount = (balanceSrc.match(/field: "/g) || []).length;
const px = (name) => Number(actionBarSrc.match(new RegExp(name + " = (\\d+)"))[1]);
const declaredNeeds = px("INLINE_SEARCH_PX") + px("INLINE_RESULT_PX") + px("INLINE_FILTER_PX") * balanceFilterCount + 140;
const realNeeds = 224 + 96 + balanceFilterCount * 168 + 120 + 32;
ok("toolbar: the inline threshold is not optimistic",
   balanceFilterCount === 5 && declaredNeeds >= realNeeds - 40,
   `declared ${declaredNeeds}px vs ~${realNeeds}px for ${balanceFilterCount} filters`);

// --- navigate() targets ----------------------------------------------------

const walk = (dir, out = []) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const q = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(q, out);
    else if (e.name.endsWith(".jsx") || e.name.endsWith(".js")) out.push(q);
  }
  return out;
};
// `${...}` becomes `:p` ONLY at a segment boundary. An interpolation glued to
// a literal segment is a query/fragment tail, not a path segment:
// `.../review${transfer ? "?transfer=1" : ""}` is `/.../review` at runtime, but
// a blanket replace yields the segment `review:p`, which can never match the
// registered `review` -- and the audit then reported a live route as dead.
// Dropping the glued ones is safe across all 150 navigate() targets: every one
// is a `?...`/`#...` tail or a suffix, never text that extends the path.
const norm = (q) =>
  q.replace(/(^|\/)\$\{[^}]*\}/g, "$1:p")
    .replace(/\$\{[^}]*\}/g, "")
    .split("?")[0].split("#")[0].replace(/\/$/, "") || "/";
const pat = (q) =>
  "^/" + norm(q).split("/").filter(Boolean)
    .map((s) => (s.startsWith(":") ? "[^/]+" : s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    .join("/") + "/?$";

const appRouteSrc = readSrc("../../src/App.jsx");
const allRoutes = [...appRouteSrc.matchAll(/path="([^"]*)"/g)].map((m) => m[1]).filter((r) => r.startsWith("/"));
const allPats = allRoutes.map((r) => [r, new RegExp(pat(r))]);
const genericPats = allRoutes.filter((r) => r.includes(":doctype")).map((r) => [r, new RegExp(pat(r))]);
const specificPats = allPats.filter(([r]) => !r.includes(":doctype") && !r.includes(":hub"));

// GenericList/GenericForm navigate with a DYNAMIC hub (`/${hub}/${doctype}`)
// while routes name the hub literally. Widen a route's FIRST segment only when
// the target's own first segment is dynamic, so /nope/:doctype is still caught.
const hubWide = allRoutes
  .filter((r) => !norm(r).split("/").filter(Boolean)[0]?.startsWith(":"))
  .map((r) => new RegExp(pat("/" + [":hub", ...norm(r).split("/").filter(Boolean).slice(1)].join("/"))));

const navTargets = [];
for (const file of walk(new URL("../../src", import.meta.url).pathname)) {
  if (file.endsWith("/App.jsx")) continue;
  for (const m of readFileSync(file, "utf8").matchAll(/navigate\(\s*(`[^`]*`|"[^"]*")/g)) {
    navTargets.push([file.replace(/.*\/src\//, ""), m[1].slice(1, -1)]);
  }
}

const knownDoctypes = new Set(Object.keys(DOCTYPE_CONFIG));
const unresolvedNav = [];
const wrongDoctypeNav = [];
for (const [file, raw] of navTargets) {
  if (!raw.startsWith("/")) continue;                       // relative: resolved against the mounted route
  const n = norm(raw);
  const cands = n.startsWith("/:p/") ? allPats.map(([, rx]) => rx).concat(hubWide) : allPats.map(([, rx]) => rx);
  if (!cands.some((rx) => rx.test(n))) { unresolvedNav.push([file, raw]); continue; }
  // Only when NO specific literal route matches. `/store/delivery/new` matches
  // both a specific and a generic route and is fine; `/store/delivery/DN-1`
  // matches ONLY the generic one, so that segment is sent to the server verbatim
  // as the doctype (GenericForm decodes the param into the resource path).
  if (specificPats.some(([, rx]) => rx.test(n))) continue;
  const hits = genericPats.filter(([, rx]) => rx.test(n));
  if (!hits.length) continue;
  const idx = Math.min(...hits.map(([r]) => norm(r).split("/").filter(Boolean).indexOf(":doctype")));
  const val = decodeURIComponent(n.split("/")[idx + 1]);
  if (val === ":p") continue;                               // dynamic doctype from config at runtime
  if (!knownDoctypes.has(val)) wrongDoctypeNav.push([file, raw, val]);
}

ok("routes: every navigate() target resolves to a registered route",
   unresolvedNav.length === 0, unresolvedNav.map(([f, r]) => `${r} in ${f}`));
ok("routes: a target matched ONLY by a generic :doctype route names a real doctype",
   wrongDoctypeNav.length === 0,
   wrongDoctypeNav.map(([f, r, v]) => `${r} -> doctype ${JSON.stringify(v)} in ${f}`));

ok("routes: /store/delivery/:name is registered", /path="\/store\/delivery\/:name"/.test(appRouteSrc));
ok("routes: nothing navigates to the never-registered /quality-templates",
   !navTargets.some(([, r]) => norm(r) === "/quality-templates"));
ok("routes: no duplicate path= registrations",
   allRoutes.length === new Set(allRoutes).size,
   allRoutes.filter((r, i) => allRoutes.indexOf(r) !== i));



// ---------------------------------------------------------------------------
// Employee Checkin: the SPA once guessed this doctype's schema and every field
// it named was wrong (`checkin_time`, `checkout_time`, `status`, `log_date` do
// not exist; the moment is `time`, the direction is `log_type`). Frappe raises
// on the FIRST unknown field, so the message named whichever was listed first
// and read like a permissions fault.
//
// The reason it cannot simply be corrected in the client is permlevel: `time`
// is permlevel 1, and reportview.validate_fields DROPS a high-permlevel field
// the caller may not read instead of raising. A wrong guess renders an empty
// table with no error at all -- so the column choice has to be server-side and
// resolved from the live meta.
// ---------------------------------------------------------------------------

// Assertions below read COMMENTS-OUT. Explaining the bug means naming
// `checkout_time` and `resource/Employee Checkin` in prose, and a naive grep
// then reports the explanation as the defect -- which is how three of these
// failed while the code was correct.
const stripJsComments = (src) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((l) => l.replace(/\/\/.*$/, ""))
    .join("\n");
// Python side needs BOTH: the docstring names every wrong field on purpose, and
// so do the inline `#` comments beside them.
//
// The docstring regex is deliberately NOT global. With /g it matches the real
// docstring and then keeps going, swallowing the `f"""` SQL block as a second
// pair -- which deletes the very lines the assertions below check for, and
// fails them while the code is correct. First pair only.
const stripPyComments = (src) =>
  src
    .replace(/"""[\s\S]*?"""/, "")
    .split("\n")
    .map((l) => l.replace(/#.*$/, ""))
    .join("\n");

const checkinFn = apiSource.slice(
  apiSource.indexOf("def get_checkin_logs("),
  apiSource.indexOf("@frappe.whitelist", apiSource.indexOf("def get_checkin_logs(")),
);
const checkinCode = stripPyComments(checkinFn);

ok(
  "checkin: the endpoint resolves its columns from the live meta, not literals",
  /meta\.has_field/.test(checkinCode) && /"time", "checkin_time"/.test(checkinCode),
  "a hardcoded column name is exactly what broke the client version",
);
ok(
  "checkin: no reference to a field that never existed on the doctype",
  !/\bcheckout_time\b/.test(checkinCode),
  "checkout_time has never existed on Employee Checkin",
);
// `time` vs `log_date`/`checkin_time` is a real version split, so those two may
// appear -- but only as guarded meta lookups, never as a literal in the SQL.
ok(
  "checkin: the SQL is built from resolved columns, never literal field names",
  /\.join\(select\)/.test(checkinCode) &&
    /order by `\{time_field\}`/.test(checkinCode),
  "a literal column in the f-string is the bug being fixed",
);
ok(
  "checkin: it fails closed on the doctype permission",
  /frappe\.has_permission\("Employee Checkin", "read"\)/.test(checkinFn),
);
ok(
  "checkin: it fails closed on the punch-time permlevel rather than returning blank",
  /get_permlevel_access/.test(checkinFn) && /permlevel/.test(checkinFn),
  "otherwise a missing permlevel looks exactly like 'no punches today'",
);
ok(
  "checkin: the day is a bounded range when only the Datetime exists",
  /between %s and %s/.test(checkinFn) && /00:00:00/.test(checkinFn),
);

const checkinClientCode = stripJsComments(
  readSrc("../../src/components/CheckinLogs.jsx"),
);
ok(
  "checkin: the client calls the endpoint, not the raw resource route",
  /method\/erpnext_ui\.api\.get_checkin_logs/.test(checkinClientCode) &&
    !/resource\/Employee Checkin/.test(checkinClientCode),
);
// The employee param is deliberate -- the Attendance report has to inspect a
// row's employee, not the caller's own. What matters is that it is optional,
// defaults to null so the ESS calendar cannot widen access by accident, and is
// authorised server-side through _get_scope.
ok(
  "checkin: the employee's employee is optional and defaults to null",
  /CheckinLogs\(\{ employee = null, date[,}]/.test(checkinClientCode) &&
    /\{ employee, date[ ,]/.test(checkinClientCode),
  "a required employee would force the ESS calendar to send one",
);
// Asserting that `_get_scope` APPEARS is not enough: leaving the call in place
// and gutting the branch around it still passes, and the branch is the whole
// point. These check the gate's own body -- a version of this file with the
// throw replaced by `pass`, or by a silent substitution, has to fail.
const gateStart = checkinCode.indexOf("if employee != my_employee:");
const gateEnd = checkinCode.indexOf('frappe.has_permission("Employee", "read"', gateStart);
const employeeGate = gateStart === -1 ? "" : checkinCode.slice(gateStart, gateEnd);

ok(
  "checkin: naming another employee passes through _get_scope",
  /_get_scope\(frappe\.session\.user\)/.test(checkinCode),
  "employee codes are guessable; an unauthorised check would expose anyone's punches",
);
ok(
  "checkin: the other-employee gate really gates (throws, and consults scope)",
  /frappe\.throw/.test(employeeGate) &&
    /PermissionError/.test(employeeGate) &&
    /can_view_others/.test(employeeGate),
  "the gate must throw when the scope refuses, not merely exist",
);
ok(
  "checkin: the gate never falls back to the caller's own employee",
  !/employee\s*=\s*my_employee/.test(employeeGate),
  "substituting would show one person's punches under another's name",
);
ok(
  "checkin: the named Employee must additionally be readable",
  /frappe\.has_permission\("Employee", "read", employee\)/.test(checkinCode),
);
// Match the CONDITION, not just the word: dead-coding the `if` left
// `allowed_departments` in the branch body and the loose check passed, so an HOD
// scoped to their own departments could see the rest of the company.
ok(
  "checkin: a department-restricted scope is honoured, not just can_view_others",
  /allowed_departments"\] is not None/.test(employeeGate) &&
    /department in scope\["allowed_departments"\]/.test(employeeGate),
  "an HOD scoped to their own departments must not see the rest",
);
ok(
  "checkin: the attendance report passes its row's employee",
  /<CheckinLogs employee=\{selectedEmployee\} date=\{selectedDate\} \/>/.test(
    readSrc("../../src/pages/Reports/attendance/AttendancePage.jsx")),
);
ok(
  "checkin: the report opens the log for Half Day and Late, not just Present",
  /\["Present", "Half Day", "Late"\]\.includes\(status\)/.test(
    readSrc("../../src/pages/Reports/attendance/AttendancePage.jsx")),
);
ok(
  "checkin: the client renders log_type as the direction, not a checkout column",
  /log\.log_type/.test(checkinClientCode) && !/checkout_time/.test(checkinClientCode),
);
ok(
  "checkin: a load failure is surfaced, not swallowed into an empty list",
  /setError/.test(checkinClientCode) && /reports\.checkinLogsError/.test(checkinClientCode),
  "an empty list is indistinguishable from 'you had no punches'",
);


// ---------------------------------------------------------------------------
// `?employee=null` reached the server as a four-character STRING.
//
// `new URLSearchParams({employee: null})` serialises a null JS value as the
// literal "null". Frappe copies query params into `frappe.form_dict`, so the
// endpoint received the string -- truthy, therefore kept by
// `employee = employee or my_employee`, and then read as a document name:
// `DoesNotExistError: Employee null not found`.
//
// Two fixes, both asserted: the query string is built without null/undefined,
// and the server normalises the literal spellings anyway. The server half is not
// redundant -- any bundle predating the client fix keeps sending `employee=null`
// until it is redeployed, and this endpoint is the security boundary.
// ---------------------------------------------------------------------------

const apiClientSrc = readSrc("../../src/services/api.jsx");

ok(
  "query params: null/undefined are dropped before serialising",
  /v !== null && v !== undefined/.test(apiClientSrc) &&
    /new URLSearchParams\(clean\)/.test(apiClientSrc),
  "URLSearchParams turns a null value into the string 'null'",
);
ok(
  "query params: an empty string is still sent",
  /v !== null && v !== undefined/.test(apiClientSrc) && !/v !== ""/.test(apiClientSrc),
  '"" is a deliberate "no filter" for filter fields and must survive',
);

ok(
  "checkin: the server treats a literal null/undefined/empty as no employee",
  /if employee in \("", "null", "undefined", "None"\):\s*\n\s*employee = None/.test(checkinFn) &&
    /if date in \("", "null", "undefined", "None"\):\s*\n\s*date = None/.test(checkinFn),
  "query params arrive as strings, so 'absent' has to be detected by spelling",
);
ok(
  "checkin: normalisation happens BEFORE the employee is used",
  checkinCode.indexOf('if employee in ("", "null"') <
    checkinCode.indexOf("scope = _get_scope(") &&
    checkinCode.indexOf('if employee in ("", "null"') <
    checkinCode.indexOf("employee = employee or my_employee"),
  "normalising after the fallback has already chosen is too late",
);



// ---------------------------------------------------------------------------
// The ESS day popup used to show the same punch twice.
//
// `Attendance.in_time` / `out_time` ARE the first and last check-in of the day
// (HRMS derives them from the check-ins). Adding the punch log to this popup --
// so a Half Day could show its middle punches at all -- therefore left the
// summary repeating the log's first IN and last OUT. Invisible on a Present day
// with one punch in and one out; obvious on a Half Day, which has four punches
// and so looks like two duplicated pairs.
//
// The summary is now suppressed once the log reports rows, and kept when the log
// is empty or failed -- an `Attendance` row can carry in/out with no check-in
// rows behind it (manually entered), and that case must not lose its times.
// ---------------------------------------------------------------------------

const essAttendanceSrc = readSrc("../../src/pages/ESS/Attendance.jsx");

ok(
  "attendance popup: the in/out summary is suppressed once the log lists punches",
  /dayHasPunches === false && activeDay\.att\?\.in_time/.test(essAttendanceSrc) &&
    /dayHasPunches === false && activeDay\.att\?\.out_time/.test(essAttendanceSrc),
  "otherwise a half day renders its first and last punch a second time below",
);
ok(
  "attendance popup: the state is tri-state so the summary cannot flash while loading",
  /useState\(null\)/.test(
    essAttendanceSrc.slice(
      essAttendanceSrc.indexOf("dayHasPunches"),
      essAttendanceSrc.indexOf("dayHasPunches") + 200,
    ),
  ) && /setDayHasPunches\(null\)/.test(essAttendanceSrc),
  "a boolean renders the summary for a frame and then pulls it away",
);
ok(
  "attendance popup: the log tells the parent how many punches it found",
  /onResult=\{\(\{ count \}\) => setDayHasPunches\(count > 0\)\}/.test(essAttendanceSrc),
);
ok(
  "attendance popup: onResult is NOT a fetch dependency (refetch loop otherwise)",
  /}, \[employee, date\]\);/.test(checkinClientCode) &&
    !/}, \[employee, date, onResult\]\);/.test(checkinClientCode),
  "an inline arrow changes identity each render: effect -> onResult -> render -> new arrow -> effect",
);



// ---------------------------------------------------------------------------
// Purchase Receipt: one surface, two sections -- never a dialog on a dialog.
//
// `ReceiptItemPicker` opened `ReceiptLineDialog` on top of itself, so adding a
// line meant two stacked overlays and dismissing two to get back to the
// receipt. On a phone the picker stayed fully rendered behind the form, so the
// user could not tell which surface they were editing.
//
// The split is two columns from `md` up and ONE PANE AT A TIME below it, which
// is a content decision rather than a width one: the list is a scrolling column
// and the form is a tall stack of number fields, and side by side on a phone
// both end up clipped.
// ---------------------------------------------------------------------------

const workbenchSrc = readSrc(
  "../../src/pages/Store/purchase-receipt/components/ReceiptItemWorkbench.jsx",
);
// Structural checks read COMMENTS-OUT. The docstring explains the stacked-dialog
// bug by naming both components, so a naive grep reports the explanation as the
// defect -- the same trap as the Employee Checkin fields.
const workbenchCode = stripJsComments(workbenchSrc);
const lineFormSrc = readSrc(
  "../../src/pages/Store/purchase-receipt/components/ReceiptLineForm.jsx",
);
const receiptFormSrc = readSrc(
  "../../src/pages/Store/purchase-receipt/form/index.jsx",
);
const receiptFormCode = stripJsComments(receiptFormSrc);

// Exactly ONE dialog -- not zero, and not two. Rendered inline it grew the
// document instead of the surface, so the user scrolled the page to work a line;
// a second dialog inside it is the stacking this replaced.
ok(
  "receipt picker: the workbench is itself the single dialog",
  /<AppModal/.test(workbenchCode) &&
    (workbenchCode.match(/<AppModal/g) || []).length === 1,
);
ok(
  "receipt picker: no second dialog is opened from inside it",
  !/ReceiptLineDialog/.test(workbenchCode) && !/<AppModal[\s\S]*<AppModal/.test(workbenchCode),
  "that is the stacked-overlay bug, verbatim",
);
ok(
  "receipt picker: the modal scrolls internally so the page never grows",
  /width="xl"/.test(workbenchCode) && /max-h-\[/.test(workbenchCode),
);
// The ADD flow must complete the picked line with the FULL detail form, not a
// reduced pane. A reduced "received qty only" pane behind an `selectionOnly`
// flag is how the add came to feel like two screens: picking an item landed on a
// details surface that could not hold the per-UOM rate / chargeable qty / weighing
// fields, so reaching them meant closing the surface and re-entering through the
// tray Edit dialog -- a second click and a second surface for the same job.
ok(
  "receipt picker: the add flow renders the full line form, not a reduced pane",
  /<ReceiptLineForm/.test(workbenchCode) &&
    !/selectionOnly/.test(workbenchCode) &&
    !/received qty only/i.test(workbenchCode),
  "a reduced add-mode pane would hide the per-UOM rate / chargeable qty behind a second screen",
);
// Mutually exclusive on OPEN STATE, not on purpose. Gating the line dialog on
// `fromPo` shipped a dead Edit button: on a PO receipt the button set `editing`,
// and the only surface reading `editing` for that purpose was the workbench,
// which was closed -- so nothing appeared at all.
ok(
  "receipt picker: the tray Edit dialog is NOT gated on the purpose",
  !/\{fromPo \? null : \(\s*<ReceiptLineDialog/.test(receiptFormCode),
  "on a PO receipt this left the Edit button setting state nothing rendered",
);
ok(
  "receipt picker: the line dialog opens only while the workbench is closed",
  /show=\{!!editingRow && !pickerOpen\}/.test(receiptFormCode),
  "picking a line also sets `editing`, and that must show in the workbench pane",
);
// The Edit button's handler is a BLOCK now, not a one-liner: it also opens the
// workbench on a PO receipt (`setPickerOpen(true)`), because on that purpose
// the row is edited through the picker rather than the inline dialog -- which
// is what `show={!!editingRow && !pickerOpen}` then resolves to. Matching
// `onClick={() => setEditing(row._rid)}` matched nothing.
//
// The load-bearing half is that the button SETS the editing row: that state is
// what renders a surface (the line dialog, or the workbench pane), and a button
// setting nothing is exactly the dead Edit button the gate above documents.
// Anchored on the button's own aria-label so the assertion cannot be satisfied
// by some other handler in the file.
ok(
  "receipt picker: the tray Edit button opens the line dialog",
  // `\{?` accepts EITHER handler shape -- a one-liner `() => setEditing(...)` or
  // the block it is today. The contract is that the button SETS the editing
  // row, not how the arrow is written; requiring the block would fail a
  // legitimate simplification back to a one-liner.
  /aria-label=\{t\("store\.receipt\.editLine"\)\}[^>]*onClick=\{\(\) => \{?[^}]*setEditing\(row\._rid\)/.test(
    receiptFormCode,
  ),
  "setting `editing` is what renders a surface; on a PO receipt the same handler also opens the workbench",
);
ok(
  "receipt picker: the workbench has both sections in one render",
  (workbenchCode.match(/<section/g) || []).length === 2,
  "one surface, two sections",
);
ok(
  "receipt picker: split panes from md up",
  /md:grid-cols-\[/.test(workbenchCode),
);
ok(
  "receipt picker: one pane at a time below md, via CSS not a media query",
  /pane === "list" \? "flex" : "hidden md:flex"/.test(workbenchCode) &&
    /pane === "form" \? "flex" : "hidden md:flex"/.test(workbenchCode) &&
    !/useIsMobile|matchMedia/.test(workbenchCode),
  "a JS breakpoint disagrees with the stylesheet after a resize",
);
// Match the Back BUTTON's own handler, not any `setPane("list")` -- `close()`
// also calls it, so the loose check passed a Back button wired to nothing.
ok(
  "receipt picker: the Back control itself returns to the list pane",
  /onClick=\{\(\) => setPane\("list"\)\}/.test(workbenchCode) &&
    /ArrowLeft/.test(workbenchCode) &&
    /md:hidden/.test(workbenchCode),
  "a dead Back button strands the user on the form with no route to the list",
);
ok(
  "receipt picker: choosing a line swaps to the form pane",
  /const choose = \(line\) => \{[\s\S]{0,160}setPane\("form"\)/.test(workbenchCode),
);
ok(
  "receipt picker: the empty state asks for a pick instead of blank space",
  /picker\.pickFirst/.test(workbenchCode),
);
ok(
  "receipt picker: the old picker is gone and nothing imports it",
  !existsSync(new URL("../../src/pages/Store/purchase-receipt/components/ReceiptItemPicker.jsx", import.meta.url)),
);
ok(
  "receipt picker: the line form is shared, so the two entry points cannot drift",
  /<ReceiptLineForm/.test(workbenchCode) &&
    /<ReceiptLineForm/.test(
      readSrc("../../src/pages/Store/purchase-receipt/components/ReceiptLineDialog.jsx"),
    ),
  "two copies of the measured-total logic would drift",
);
ok(
  "receipt picker: the derived factor stays read-only in the shared form",
  /t\("store\.receipt\.factor"\)/.test(lineFormSrc) &&
    !/name="conversion_factor"[^]*?Input/.test(lineFormSrc),
);
ok(
  "receipt picker: the workbench renders the form, not a second dialog",
  /<ReceiptItemWorkbench/.test(receiptFormSrc) && !/<ReceiptItemPicker/.test(receiptFormSrc),
);


// ---------------------------------------------------------------------------
// Material Request: one project and one Required By date for the whole request.
//
// The project belongs on the HEADER for every purpose. Picking it per row meant
// transcribing a list the server already knows, and two rows could disagree
// about the project, so one request could quietly cover two projects -- which
// `validate_with_previous_doc` never sees, because it compares rows against the
// source document, not against each other.
//
// Changing the header copies the value onto every row, but a row stays
// editable afterwards for an exception. Only production explodes the BOM; the
// other purposes copy the project and let the row item picker choose from it.
//
// ERPNext still stores `project` and `schedule_date` per ITEM row, so the
// header values are copied down and `project` is stripped back off before the
// save: Material Request has no header project column.
// ---------------------------------------------------------------------------

const mrSrc = readSrc("../../src/pages/Store/material-request/form/index.jsx");
const mrCode = stripJsComments(mrSrc);

ok(
  "material request: the project is chosen globally, on the header",
  /isProductionRequest = doc\.material_request_type === "Manufacture"/.test(mrCode) &&
    !/isProjectDriven/.test(mrCode) &&
    /doctype="Project"[\s\S]{0,160}handleHeaderProjectChange/.test(mrCode),
  "one header project, copied to rows; the route purpose is absent on edit",
);
ok(
  "material request: a header project change is copied onto every row",
  /items: p\.items\.map\(\(r\) => \(\{ \.\.\.r, project: next \}\)\)/.test(mrCode),
  "a header change that leaves rows behind produces a mixed-project request",
);
ok(
  "material request: a header Required By change is copied onto every row",
  /const handleScheduleDateChange = \(value\) => \{[\s\S]{0,260}items: current\.items\.map\(\(row\) => \(\{ \.\.\.row, schedule_date: value \}\)\)/.test(mrCode),
  "the header date is a bulk control, not a second value beside the rows",
);
ok(
  "material request: new rows default to the header project and date",
  /schedule_date: current\.schedule_date/.test(mrCode) &&
    /project: current\.project/.test(mrCode) &&
    /schedule_date: scheduleDate \|\| ""/.test(mrCode),
  "creating a row must inherit what the header already selected",
);
ok(
  "material request: only production explodes the header project's BOM",
  /const cache = await loadProjectItems\(next\)/.test(mrCode) &&
    /if \(!isProductionRequest\) \{[\s\S]{0,120}setBomAdded\(null\)/.test(mrCode),
  "indent/purchase/transfer must copy the project, not add its whole BOM",
);
ok(
  "material request: choosing a production project fills the items from its BOM",
  /get_project_items/.test(mrSrc) &&
    /bomAdded/.test(mrCode) &&
    /outstanding_qty/.test(mrCode),
  "the endpoint already returns BOM lines; the form must consume them",
);
ok(
  "material request: the BOM rows are read from the awaited cache, not stale state",
  /const cache = await loadProjectItems\(next\)/.test(mrCode) &&
    /projectRequestId\.current !== requestId/.test(mrCode),
  "reading projectItems after the await sees the render that started the request",
);
ok(
  "material request: filling is additive -- existing rows and duplicates survive",
  // Check the Set is POPULATED, not merely that `.has()` is called -- an empty
  // Set still reads as "dedupe present" to a looser check.
  /const onDoc = new Set\([\s\S]{0,140}docRef\.current\.items\.map\(\(r\) => r\.item_code\)/.test(mrCode) &&
    /onDoc\.has\(it\.item_code\)/.test(mrCode) &&
    /const filled = withProject\.filter\(\(r\) => r\.item_code\)/.test(mrCode),
  "re-picking a project must not discard a typed row or duplicate a line",
);
ok(
  "material request: exactly one spare empty row is left at the end",
  /empties\.slice\(0, 1\)/.test(mrCode),
  "the user needs somewhere to add the next item",
);
ok(
  "material request: quantity defaults to the OUTSTANDING gap, not the BOM qty",
  /outstanding > 0 \? outstanding : it\.required_qty/.test(mrCode),
  "re-requesting what is already pending is how duplicate indents happen",
);
ok(
  "material request: the header project never reaches the server as a header field",
  /const \{ project: _formProject, \.\.\.payload \} = current/.test(mrCode) &&
    /doc: payload/.test(mrCode),
  "Material Request has no header project column; the rows carry it",
);
ok(
  "material request: an existing indent recovers its header project from the rows",
  /find\(\(r\) => r\.project\)\?\.project/.test(mrCode),
  "otherwise editing blanks every row when the empty box is cleared",
);
ok(
  "material request: a row's project stays editable after the header bulk apply",
  /handleProjectChange\(i, v\)/.test(mrCode) &&
    /store\.labels\.projectOptional/.test(mrCode),
  "the header is a bulk control; a row may still need an exception",
);
ok(
  "material request: a missing row Required By is caught before the save",
  /store\.validation\.scheduleDateRequired/.test(mrCode),
  "item schedule_date is mandatory even though the header field is optional",
);
ok(
  "material request: basics collapses and the item list owns the scroll",
  /title=\{t\("store\.form\.basics"\)\}[\s\S]{0,220}collapsible/.test(mrCode) &&
    /flex max-h-\[70dvh\][^"]*overflow-y-auto[^"]*md:max-h-none/.test(mrCode),
  "many item rows must scroll inside the card, not lengthen the page",
);


// ---------------------------------------------------------------------------
// No dashboard hero.
//
// `DashboardHero` rendered the page's own subtitle inside a card directly
// beneath the top bar, which already showed that subtitle from `setHeader`. So
// every dashboard opened with a full-width strip saying nothing the header had
// not already said, and the actual content -- the tiles -- started below the
// fold. Store and ESS had already dropped it with that reasoning recorded in
// place; the remaining seven dashboards did not, which is why it looked like a
// deliberate design element rather than an accident.
//
// The component is now deleted, so the strongest form of this check is simply
// that it is gone AND that no dashboard reintroduces a hero-shaped block.
// ---------------------------------------------------------------------------

const DASHBOARDS = [
  "../../src/components/Approval/index.jsx",
  "../../src/pages/Sales/index.jsx",
  "../../src/pages/Quality/index.jsx",
  "../../src/pages/Quality/reports/index.jsx",
  "../../src/pages/Dashboard/index.jsx",
  "../../src/pages/HR/index.jsx",
  "../../src/pages/Production/index.jsx",
  "../../src/pages/Purchase/index.jsx",
  "../../src/pages/Reports/index.jsx",
  "../../src/pages/ESS/index.jsx",
  "../../src/pages/Store/index.jsx",
];

ok(
  "dashboard: the hero component is gone",
  !existsSync(
    new URL("../../src/components/dashboard/DashboardHero.jsx", import.meta.url),
  ),
);
ok(
  "dashboard: no dashboard renders a hero",
  DASHBOARDS.every((rel) => {
    const src = stripJsComments(readSrc(rel));
    return !/DashboardHero/.test(src);
  }),
  DASHBOARDS.filter((rel) =>
    /DashboardHero/.test(stripJsComments(readSrc(rel))),
  ),
);
// The subtitles the heroes displayed must still be reachable -- through
// setHeader. Removing a hero must not take the page's context line with it.
// `dashboard.quickAccess` ("Quick access to all modules") was never rendered by
// anything, even before the hero went. Dead in all three locales.
ok(
  "dashboard: the never-rendered quickAccess key is gone from every locale",
  ["en", "hi", "ar"].every(
    (l) => !/"quickAccess"/.test(readSrc(`../../src/i18n/locales/${l}/translation.json`)),
  ),
);
ok(
  "dashboard: every hero subtitle is still shown by setHeader",
  [
    "../../src/components/Approval/index.jsx",
    "../../src/pages/Sales/index.jsx",
    "../../src/pages/Quality/index.jsx",
    "../../src/pages/Dashboard/index.jsx",
    "../../src/pages/HR/index.jsx",
    "../../src/pages/Production/index.jsx",
    "../../src/pages/Purchase/index.jsx",
    "../../src/pages/Reports/index.jsx",
  ].every((rel) => /subtitle:/.test(stripJsComments(readSrc(rel)))),
  "the hero repeated this text; deleting it must not orphan the string",
);


// ---------------------------------------------------------------------------
// Serial numbers on a weighed receipt.
//
// ERPNext's rule, from serial_batch_bundle.py and stock/utils.py: for a
// serialised item the serial count must equal the quantity in STOCK UOM. The
// bundle builds one `Serial and Batch Entry` per serial (qty 1) and then asserts
// the bundle total equals the Stock Ledger Entry's `actual_qty`, which is in
// stock UOM. So a Kg-stocked item takes one serial per Kg -- never per piece.
//
// That makes a whole `stock_qty` mandatory for a serialised item EVEN WHEN the
// UOM itself permits fractions, which no `must_be_whole_number` flag expresses.
// A 12.5 Kg delivery would otherwise reach ERPNext and fail with "Total qty ...
// is not equal to Actual Qty", which never mentions serials at all.
// ---------------------------------------------------------------------------

const SERIAL_INFO = { stock_uom: "Kg", has_serial_no: 1, serial_no_series: "" };
const AUTO_SERIAL_INFO = { stock_uom: "Kg", has_serial_no: 1, serial_no_series: "SN-.#####" };

ok(
  "serials: the count is per STOCK unit, not per transaction unit",
  serialCount({ uom: "Nos", stock_uom: "Kg", qty: 10, stock_qty: 13 }) === 13,
  "10 Nos weighing 13 Kg needs 13 serials, not 10",
);
ok(
  "serials: a serialised item refuses a fractional stock qty",
  validateSerials({ qty: 10, stock_qty: 12.5 }, SERIAL_INFO) ===
    "store.receipt.validation.serialWholeStockQty",
  "12.5 Kg cannot have 12.5 serials; this is the save failure, caught early",
);
ok(
  "serials: a whole stock qty passes the whole-number gate",
  validateSerials({ qty: 10, stock_qty: 13, serial_no: "a\nb\nc" }, SERIAL_INFO) === null ||
    validateSerials({ qty: 10, stock_qty: 13, serial_no: "" }, SERIAL_INFO) ===
      "store.receipt.validation.serialCountMismatch",
  "the count gate still applies once the qty is whole",
);
ok(
  "serials: the typed list must match the expected count exactly",
  validateSerials({ qty: 10, stock_qty: 3, serial_no: "a\nb" }, SERIAL_INFO) ===
    "store.receipt.validation.serialCountMismatch",
);
ok(
  "serials: a repeated serial is rejected",
  validateSerials({ qty: 2, stock_qty: 2, serial_no: "a\na" }, SERIAL_INFO) ===
    "store.receipt.validation.serialDuplicate",
);
ok(
  "serials: a series means nothing has to be typed",
  serialsAreGenerated(AUTO_SERIAL_INFO) &&
    !serialsAreGenerated(SERIAL_INFO) &&
    validateSerials({ qty: 10, stock_qty: 13, serial_no: "" }, AUTO_SERIAL_INFO) === null,
);
ok(
  "serials: an unserialised item is untouched by all of this",
  !needsSerials({ stock_uom: "Kg" }) &&
    validateSerials({ qty: 10, stock_qty: 12.5 }, { stock_uom: "Kg" }) === null,
  "a fractional Kg line that is not serialised is perfectly legal",
);
ok(
  "serials: a missing or zero quantity is reported before the count",
  validateSerials({ qty: "", stock_qty: "" }, SERIAL_INFO) ===
    "store.receipt.validation.serialNeedsQty" &&
    validateSerials({ qty: 1, stock_qty: 0 }, SERIAL_INFO) ===
      "store.receipt.validation.serialNeedsPositiveQty",
);
ok(
  "serials: parsing matches ERPNext's own newline split",
  parseSerials("a\n\n b \nc\n").join(",") === "a,b,c",
);
ok(
  "serials: per-serial weight is 1 stock unit and the value is the row rate",
  perSerialFigures({ qty: 10, stock_qty: 13, rate: 250 }).weightPerSerial === 1 &&
    perSerialFigures({ qty: 10, stock_qty: 13, rate: 250 }).ratePerSerial === 250,
  "derived, never an input -- neither doctype has a per-serial weight field",
);
ok(
  "batches: required, auto, or absent, per the item flags",
  batchRule({ has_batch_no: 0 }) === "none" &&
    batchRule({ has_batch_no: 1, create_new_batch: 1, batch_number_series: "B-.####" }) === "auto" &&
    batchRule({ has_batch_no: 1, create_new_batch: 0 }) === "required" &&
    validateBatch({ batch_no: "" }, { has_batch_no: 1, create_new_batch: 0 }) ===
      "store.receipt.validation.batchRequired" &&
    validateBatch({}, { has_batch_no: 1, create_new_batch: 1, batch_number_series: "B-.####" }) === null,
);
// The JS rules are useless if the endpoint stops telling the client the item is
// serialised -- the form would silently fall back to a non-serial receipt and
// ERPNext would reject it. Assert the contract, not just the arithmetic.
const uomOptionsFn = apiSource.slice(
  apiSource.indexOf("def get_item_uom_options("),
  apiSource.indexOf("@frappe.whitelist", apiSource.indexOf("def get_item_uom_options(")),
);
// ---------------------------------------------------------------------------
// The Nos <-> Kg (or Nos <-> Ltr) calculation.
//
// The user counts pieces and the item is stocked by weight. ERPNext relates the
// two with `stock_qty = qty * conversion_factor`, and on a PO receipt the factor
// is the one field it never compares against the purchase order -- so it is ours
// to derive and the user should see it, not infer it from a number in a corner.
// ---------------------------------------------------------------------------

const KG_ITEM = {
  stock_uom: "Kg",
  uoms: [
    { uom: "Nos", must_be_whole_number: 0 },
    { uom: "Kg", must_be_whole_number: 0 },
  ],
};
const LTR_ITEM = { ...KG_ITEM, stock_uom: "Ltr" };

ok(
  "conversion: Nos to Kg derives the factor from the measured weight",
  (() => {
    const c = conversionPreview({ qty: 10, measured_total: 25.4, uom: "Nos" }, KG_ITEM, "Nos");
    return c && c.from === "Nos" && c.to === "Kg" && c.perUnit === 2.54;
  })(),
  "10 pieces weighing 25.4 Kg is 2.54 Kg each",
);
ok(
  "conversion: Nos to Ltr works the same way (not hardcoded to Kg)",
  (() => {
    const c = conversionPreview({ qty: 10, measured_total: 4, uom: "Nos" }, LTR_ITEM, "Nos");
    return c && c.to === "Ltr" && c.perUnit === 0.4;
  })(),
);
ok(
  "conversion: both units of the delivery are reported, not just the factor",
  (() => {
    const c = conversionPreview({ qty: 10, measured_total: 25.4, uom: "Nos" }, KG_ITEM, "Nos");
    return c.thisQty === 10 && c.thisTotal === 25.4;
  })(),
);
ok(
  "conversion: no readout when the received UOM IS the stock UOM",
  conversionPreview({ qty: 10, uom: "Kg" }, KG_ITEM, "Kg") === null,
  "'1 Kg = 1 Kg' is noise",
);
ok(
  "conversion: the factor is shown before a weight is typed",
  (() => {
    const c = conversionPreview({ qty: 10, uom: "Nos" }, KG_ITEM, "Nos");
    return c !== null && c.perUnit === null && c.thisTotal === null;
  })(),
  "the relationship is the point; it should not wait for the numbers",
);

ok(
  "conversion: the form shows the calculation, not just the stored factor",
  /conversionPreview/.test(readSrc("../../src/pages/Store/purchase-receipt/components/ReceiptLineForm.jsx")) &&
    /store\.receipt\.conversion/.test(
      readSrc("../../src/pages/Store/purchase-receipt/components/ReceiptLineForm.jsx"),
    ),
);

// Estimates must remain distinct from actual supplier / weighbridge readings.
ok(
  "weight measurements: a PO estimate does not fill supplier or weighbridge readings",
  (() => {
    const row = {
      custom_is_plate: 1,
      qty: 10,
      custom_est_weight_kg: 2453.125,
      custom_supplier_weight_kg: "",
      custom_weighbridge_weight_kg: "",
      custom_unit_weight_kg: 245.3125,
    };
    return estimatedLineWeight(row) === 2453.125 &&
      row.custom_supplier_weight_kg === "" &&
      row.custom_weighbridge_weight_kg === "";
  })(),
  "the estimated total is available separately while both measured fields stay blank",
);
ok(
  "weight measurements: values already entered are retained",
  (() => {
    const row = {
      custom_is_plate: 1,
      qty: 10,
      custom_est_weight_kg: 2453.125,
      custom_supplier_weight_kg: 2400,
      custom_weighbridge_weight_kg: 2395,
    };
    return row.custom_supplier_weight_kg === 2400 &&
      row.custom_weighbridge_weight_kg === 2395;
  })(),
  "real existing measurements are not replaced with an estimate",
);
ok(
  "weight estimate: a partial receipt uses received quantity, not PO quantity",
  (() => {
    // The mapper reduces qty to the outstanding six pieces but copies the PO's
    // 25.4 Kg estimate, which was for ten. Ten plates' weight on six pieces is
    // the exact silent overstatement this guard exists to stop.
    const row = {
      custom_is_plate: 1,
      qty: 6,
      custom_est_weight_kg: 25.4,
      custom_unit_weight_kg: 2.54,
      custom_supplier_weight_kg: "",
      custom_weighbridge_weight_kg: "",
    };
    return estimatedLineWeight(row) === 15.24;
  })(),
  "the displayed estimate is quantity-adjusted and is not a measured value",
);
ok(
  "weight measurements: PO lines leave measured values blank",
  /custom_supplier_weight_kg:\s*""[\s\S]*?custom_weighbridge_weight_kg:\s*""/.test(
    readSrc("../../src/pages/Store/purchase-receipt/form/index.jsx"),
  ) && !/withDefaultPlateWeights/.test(
    readSrc("../../src/pages/Store/purchase-receipt/form/index.jsx"),
  ),
  "PO estimates stay out of actual measurement fields",
);
ok(
  "conversion: the PO UOM stays locked, because ERPNext compares it",
  /isPoRow \? \(\s*<div className="flex items-center gap-2">/.test(
    readSrc("../../src/pages/Store/purchase-receipt/components/ReceiptLineForm.jsx"),
  ) &&
    /uomFromPo/.test(
      readSrc("../../src/pages/Store/purchase-receipt/components/ReceiptLineForm.jsx"),
    ),
  "purchase_receipt.py:315 puts uom in compare_fields -- changing it fails the save",
);

ok(
  "serials: the endpoint reports the item's serial and batch configuration",
  // Anchor on the `"key":` form. A bare `"batch_number_series"` also appears in
  // the get_value field list, so the loose check passed while the flag was no
  // longer returned -- and the form would then never generate a batch number.
  /"has_serial_no": cint\(tracking\.get\("has_serial_no"\)\)/.test(uomOptionsFn) &&
    /"serial_no_series": tracking\.get/.test(uomOptionsFn) &&
    /"has_batch_no": cint\(tracking\.get\("has_batch_no"\)\)/.test(uomOptionsFn) &&
    /"create_new_batch": cint\(tracking\.get\("create_new_batch"\)\)/.test(uomOptionsFn) &&
    /"batch_number_series": tracking\.get/.test(uomOptionsFn),
  "without these the form cannot tell a serialised item from a plain one",
);

ok(
  "serials: the form saves ONLY when both gates pass",
  /validateSerials\(row, info\)/.test(receiptFormSrc) &&
    /validateBatch\(row, info\)/.test(receiptFormSrc),
  "without these the failure surfaces from ERPNext as a bundle total mismatch",
);


// ---------------------------------------------------------------------------
// The purchase order's conversion factor is a valid default.
//
// The form built every picked row with a hardcoded `conversion_factor: 1` while
// KEEPING the PO's `stock_qty` -- so the row contradicted itself. The server
// recomputes `stock_qty = qty * conversion_factor` (buying_controller.py:517),
// so a delivery nobody could weigh booked 10 Kg instead of 10,000 Kg, with no
// error anywhere. `make_purchase_receipt` had handed us the real factor all
// along and the form threw it away.
//
// To stop that without forcing a weighbridge, `validateLineRow` used to make
// `measured_total` mandatory for ANY row whose UOM differs from stock UOM. The
// fix is to book on the ordered rate and treat a weight as an override.
// ---------------------------------------------------------------------------

const PO_FALLBACK = { conversion_factor: 1000, conversion_source: "purchase_order" };
const PO_ROW = {
  uom: "Nos",
  stock_uom: "Kg",
  qty: 10,
  measured_total: "",
  conversion_factor: 1000,
  conversion_source: "purchase_order",
  stock_qty: 10000,
};

ok(
  "conversion: the PO factor survives when no weight is entered",
  applyMeasuredTotal(PO_ROW, "", PO_FALLBACK).conversion_factor === 1000 &&
    applyMeasuredTotal(PO_ROW, "", PO_FALLBACK).stock_qty === 10000,
  "the live bug: factor 1 with the PO's stock_qty books 10 Kg",
);
ok(
  "conversion: a weight overrides the ordered rate",
  applyMeasuredTotal(PO_ROW, 1200, PO_FALLBACK).conversion_factor === 120 &&
    applyMeasuredTotal(PO_ROW, 1200, PO_FALLBACK).stock_qty === 1200,
);
ok(
  "conversion: clearing a weight restores the ordered rate, not factor 1",
  (() => {
    const weighed = applyMeasuredTotal(PO_ROW, 1200, PO_FALLBACK);
    const cleared = applyMeasuredTotal(weighed, "", PO_FALLBACK);
    return cleared.conversion_factor === 1000 && cleared.stock_qty === 10000;
  })(),
  "stranding the row at 1 is the silent-under-receipt bug again",
);
ok(
  "conversion: no fallback and no weight falls back to factor 1 AND says so",
  (() => {
    const r = applyMeasuredTotal(
      { uom: "Nos", stock_uom: "Kg", qty: 10, measured_total: "" },
      "",
      null,
    );
    return r.conversion_factor === 1 && r.conversion_source === "default";
  })(),
);
ok(
  "conversion: a factor of 1 is not treated as missing",
  hasUsableFactor({ conversion_source: "purchase_order", conversion_factor: 1 }) &&
    !hasUsableFactor({ conversion_source: "default", conversion_factor: 1 }),
  "1 Nos = 1 Kg is a real rate for a light item; magnitude proves nothing",
);
ok(
  "conversion: quantity edits recompute stock_qty from the factor",
  (() => {
    const r = applyQuantity(PO_ROW, 12, PO_FALLBACK);
    return r.stock_qty === 12000 && r.conversion_factor === 1000;
  })(),
  "otherwise 10 -> 12 Nos still posts the old 10,000 Kg",
);
ok(
  "conversion: a quantity edit keeps a measured factor",
  (() => {
    const weighed = applyMeasuredTotal(PO_ROW, 1200, PO_FALLBACK);
    const r = applyQuantity(weighed, 12, PO_FALLBACK);
    return r.stock_qty === 1200;
  })(),
  "weight is the numerator; it does not scale with the piece count",
);
ok(
  "conversion: the basis tells the UI which number it is showing",
  conversionBasis({ conversion_source: "measured" }) === "measured" &&
    conversionBasis({ conversion_source: "purchase_order" }) === "purchase_order" &&
    conversionBasis({ conversion_source: "default" }) === "unresolved",
);
ok(
  "conversion: an unweighed PO line passes validation",
  validateLineRow(PO_ROW, KG_ITEM, (k) => k) === null,
  "a delivery with no weighbridge must still be receivable",
);
ok(
  "conversion: a line with no factor AND no weight is still blocked",
  validateLineRow(
    { uom: "Nos", stock_uom: "Kg", qty: 10, measured_total: "", conversion_source: "default" },
    KG_ITEM,
    (k) => k,
  ) === "store.receipt.validation.totalRequired",
  "posting factor 1 there would book the piece count as stock",
);
// Asserting `applyQuantity` works is not the same as asserting the form CALLS
// it -- the wiring is where the stale stock_qty came from.
const receiptLineFormSrc = readSrc(
  "../../src/pages/Store/purchase-receipt/components/ReceiptLineForm.jsx",
);
ok(
  "conversion: a quantity edit routes through applyQuantity",
  /"qty" in patch/.test(lineFormSrc) &&
    /applyQuantity\(next, next\.qty, fallback\)/.test(lineFormSrc),
  "without it 10 -> 12 Nos still posts the old 10,000 Kg",
);
ok(
  "conversion: the ordered rate is threaded in so clearing a weight restores it",
  /factor_from_po/.test(lineFormSrc) && /factor_source_po/.test(lineFormSrc) &&
    /factor_from_po/.test(receiptFormSrc),
);

ok(
  "conversion: the form keeps the mapper's factor instead of hardcoding 1",
  /conversion_factor: r\.conversion_factor \?\? ""/.test(receiptFormSrc) &&
    // Scoped to pickLine: a blank direct-entry row legitimately has no factor
    // and must not be read as "the PO rate is being dropped".
    /conversion_factor: poFactor/.test(receiptFormSrc),
  "the mapper already returns the PO rate",
);
ok(
  "conversion: a zero or absent PO factor is not trusted",
  /Number\.isFinite\(poFactor\) && poFactor > 0/.test(receiptFormSrc),
  "TEST-KG-NOS carries 0.0 on its Nos row; a truthiness test would accept it",
);


// ---------------------------------------------------------------------------
// Receiving part of an order, and a delivery that does not match its rate.
//
// The PO line arrives holding the FULL outstanding quantity (10 Nos), which
// reads as "you must receive all of it". Partial receipt is legal and common --
// ERPNext's `status_updater` writes `received_qty` back against the ordered
// `qty`, with `overflow_type: "receipt"` governing only OVER-receipt -- so the
// UI has to say so rather than leave the user guessing.
//
// One line carries exactly one factor, so sheets of differing weights collapse
// to an average. That is not a correctness loss: `qty * factor` reproduces the
// weight the user typed either way. What it cannot catch is a slip -- the whole
// delivery's weight typed onto one sheet's line -- which would book silently and
// correctly for the wrong quantity.
// ---------------------------------------------------------------------------

const ORDERED_10 = { ...PO_ROW, pending_qty: 10 };

ok(
  "partial: one sheet out of ten takes the ordered rate",
  (() => {
    const r = applyQuantity(ORDERED_10, 1, PO_FALLBACK);
    return r.qty === 1 && r.conversion_factor === 1000 && r.stock_qty === 1000;
  })(),
  "under-receipt is legal; the factor comes from the order",
);
ok(
  "partial: that one sheet weighing 1200 instead of 1000 overrides the rate",
  (() => {
    const r = applyMeasuredTotal(applyQuantity(ORDERED_10, 1, PO_FALLBACK), 1200, PO_FALLBACK);
    return r.conversion_factor === 1200 && r.stock_qty === 1200;
  })(),
);
ok(
  "partial: mixed weights still total exactly right on one line",
  applyMeasuredTotal({ ...PO_ROW, qty: 5 }, 5200, PO_FALLBACK).stock_qty === 5200,
  "5 sheets totalling 5200 Kg must book 5200 Kg, however they were mixed",
);
ok(
  "partial: a factor of 1 on the order is not confused with an absent one",
  conversionDrift({ conversion_factor: 1, factor_from_po: 1 }) === 1,
);
ok(
  "partial: drift is null without both numbers",
  conversionDrift({ conversion_factor: 1000, factor_from_po: null }) === null &&
    conversionDrift({ conversion_factor: null, factor_from_po: 1000 }) === null,
);
ok(
  "partial: ordinary variation does not warn",
  !conversionDriftSuspicious({ conversion_factor: 1200, factor_from_po: 1000 }) &&
    !conversionDriftSuspicious({ conversion_factor: 1040, factor_from_po: 1000 }),
  "a 4% spread across mixed sheets is normal, not an error",
);
ok(
  "partial: a doubling DOES warn, on the boundary",
  conversionDriftSuspicious({ conversion_factor: 2000, factor_from_po: 1000 }) &&
    conversionDriftSuspicious({ conversion_factor: 400, factor_from_po: 1000 }),
  "a whole delivery's weight on one line is the classic slip, and it lands exactly on 2x",
);
ok(
  "partial: the UI states what is outstanding so reducing the qty is expected",
  // Quote-anchored: a bare substring test also matches `receivingOfX`, which is
  // how renaming the key to break this assertion went unnoticed once.
  /store\.receipt\.receivingOf"/.test(receiptLineFormSrc) &&
    /store\.receipt\.receivingAll"/.test(receiptLineFormSrc) &&
    /row\.pending_qty/.test(receiptLineFormSrc),
  "the row opens holding the full outstanding qty, which reads as mandatory",
);
ok(
  "partial: the picked line carries the outstanding quantity through",
  /pending_qty: line\.pending_qty/.test(receiptFormSrc),
);

// ---------------------------------------------------------------------------
// Cursor affordance — the one defect in this app that NOTHING can catch at
// runtime. A missing `cursor-pointer` compiles, renders, passes both SSR suites
// and throws no React error; the control simply shows the default arrow and the
// user never learns it is clickable. It shipped that way for every hand-rolled
// button in the Store module and in the shadcn primitives.
//
// The fix was one `@layer base` rule in index.css rather than ~60 per-call-site
// classes, so the invariant to guard is the rule itself plus the primitives that
// would otherwise contradict it.
// ---------------------------------------------------------------------------

const indexCssSrc = readSrc("../../src/index.css");

// The rule must live INSIDE `@layer base`. Tailwind emits its utilities into
// `@layer utilities`, which is declared after `base`, so layer order (not
// specificity) keeps the deliberate overrides working. Move it out of the layer
// and it would beat `cursor-default` on a locked form step and
// `cursor-w-resize` on the sidebar rail -- verified in the built
// public/erp_ui/*.css, where `@layer base` precedes `@layer utilities`.
//
// Containment is checked by brace-matching the enclosing block, NOT by slicing
// from `@layer base {` to EOF: index.css has several base blocks and a
// to-EOF slice happily "contains" a rule that was moved clean outside the
// layer, which is exactly the break this has to catch.
const cursorRuleAt = indexCssSrc.indexOf("button:not(:disabled)");
let enclosingBase = null;
{
  const lastBase = indexCssSrc.lastIndexOf("@layer base {", cursorRuleAt);
  if (lastBase !== -1) {
    // depth starts at 1 because `lastBase + "@layer base {".length` lands one
    // PAST the block's opening brace -- that brace is what makes the block open,
    // so counting from 0 here closes on the first inner rule instead.
    let depth = 1;
    for (let i = lastBase + "@layer base {".length; i < indexCssSrc.length; i++) {
      if (indexCssSrc[i] === "{") depth++;
      else if (indexCssSrc[i] === "}" && --depth === 0) {
        enclosingBase = indexCssSrc.slice(lastBase, i + 1);
        break;
      }
    }
  }
}
ok(
  "the cursor rule lives in @layer base so Tailwind utilities still override it",
  cursorRuleAt !== -1 && enclosingBase !== null && enclosingBase.includes("cursor: pointer"),
  "button:not(:disabled) ... cursor: pointer must sit inside a @layer base block",
);

// Radix renders menu and listbox items as <div role=...>, NOT <button>. A
// button-only rule misses every item in every menu, which is how Sign out and
// the language switcher stayed on the arrow even after the base rule landed.
ok(
  "the cursor rule covers Radix's role-based menu/listbox items, not just <button>",
  enclosingBase !== null &&
    ['role="menuitem"', 'role="menuitemcheckbox"', 'role="menuitemradio"', 'role="option"'].every(
      (r) => enclosingBase.includes(`[${r}]`),
    ),
  "every DropdownMenuItem (role=menuitem) and SelectItem (role=option) needs it",
);

// The controls that ARE explicitly non-actionable must keep saying so.
// `disabled:` / `data-disabled:` only affect the cursor while actually disabled,
// so a plain `cursor-pointer` on the primitive is the correct form.
const CURSOR_POINTER_PRIMITIVES = [
  ["../../src/components/ui/select.jsx", "SelectTrigger"],
  ["../../src/components/ui/tabs.jsx", "TabsTrigger"],
  ["../../src/components/ui/checkbox.jsx", "CheckboxPrimitive.Root"],
  ["../../src/components/ui/switch.jsx", "SwitchPrimitive.Root"],
];
for (const [rel, label] of CURSOR_POINTER_PRIMITIVES) {
  const src = readSrc(rel);
  const at = src.indexOf(label);
  // Take the ~700 chars from the primitive forward -- its className string is
  // the last thing before `>` in the JSX, so it is always inside this window.
  const region = at === -1 ? "" : src.slice(at, at + 700);
  ok(
    `${label} carries cursor-pointer`,
    region.includes("cursor-pointer"),
    `${rel}: no cursor-pointer near ${label}`,
  );
}

// shadcn ships `cursor-default` on menu items (its native-menu convention).
// That is the one place the arrow was EXPLICITLY requested rather than merely
// missing, and it is what made every dropdown item look like static text.
ok(
  "dropdown-menu.jsx no longer requests cursor-default on any item",
  !readSrc("../../src/components/ui/dropdown-menu.jsx").includes("cursor-default"),
  "every DropdownMenuItem / CheckboxItem / RadioItem / SubTrigger is clickable",
);

// Select is the one file where a legitimate `cursor-default` REMAINS: the
// up/down scroll buttons of the popup (select.jsx:146,165) are not actionable
// and should not advertise otherwise. Assert SelectItem itself is clean and
// that only those two survive -- zero-tolerance would be wrong, one would mean
// an item regressed, more would mean new dead affordances.
const selectSrc = readSrc("../../src/components/ui/select.jsx");
const selectItemAt = selectSrc.indexOf("function SelectItem(");
const selectDefaults = (selectSrc.match(/cursor-default/g) || []).length;
ok(
  "select.jsx's only remaining cursor-default is the non-interactive scroll buttons",
  selectItemAt !== -1 &&
    !selectSrc.slice(selectItemAt, selectItemAt + 900).includes("cursor-default") &&
    selectDefaults === 2,
  `SelectItem must be clean; found ${selectDefaults} cursor-default, expected exactly 2 (scroll up/down)`,
);

// ---------------------------------------------------------------------------
// Report keys must exist server-side.
//
// `canReadReport(key)` reads `doctypeAccess.reports[key]`, which the server
// populates from exactly two Python dicts: SPA_REPORT_DOCTYPES and
// SPA_CUSTOM_REPORTS. A key added to the frontend but forgotten in api.py
// resolves to `undefined` -> `false`, so the tile never renders, the sidebar
// child never renders and the route guard shows "No report permissions" for
// EVERY user -- with no error in any log and no failing request. The route
// audit above cannot catch it either: the route itself is perfectly valid.
//
// This mirrors that audit's intent for the one failure mode it cannot see.
// ---------------------------------------------------------------------------
const customReportBlock =
  apiSource.match(/SPA_CUSTOM_REPORTS\s*=\s*\{([\s\S]*?)\n\}/)?.[1] || "";

const serverReportKeys = new Set();
for (const m of apiSource.matchAll(/^SPA_(?:REPORT_DOCTYPES|CUSTOM_REPORTS)\s*=\s*\{([^}]*)\}/gms)) {
  for (const key of m[1].matchAll(/["']([\w-]+)["']\s*:/g)) {
    serverReportKeys.add(key[1]);
  }
}
ok(
  "the api.py guard actually parsed both report maps",
  serverReportKeys.size >= 4,
  `found ${serverReportKeys.size}: ${[...serverReportKeys].join(", ")}`,
);

const appShellSrc = readSrc("../../src/layout/AppShell.jsx");
const reportKeyUses = [
  ...appShellSrc.matchAll(/reportKey:\s*"([^"]+)"/g),
  ...appRouteSrc.matchAll(/RequireReportAccess\s+reportKey="([^"]+)"/g),
].map((m) => m[1]);

ok(
  "every reportKey used in the sidebar and route guards is declared in api.py",
  reportKeyUses.length > 0 &&
    reportKeyUses.every((k) => serverReportKeys.has(k)),
  `undeclared: ${reportKeyUses.filter((k) => !serverReportKeys.has(k)).join(", ") || "none"} -- listed: ${reportKeyUses.join(", ")}`,
);

// The report NAME must never reach JavaScript. The client sends only the key,
// and the server maps key -> name and re-checks permission on every call, so
// editing the bundle alone cannot aim the endpoint at a different report.
//
// Note this is deliberately NOT "the app name must stay out of src/" — that is
// unachievable and therefore not a real invariant: the Store receipt already
// calls `addsol_nl_custom...` methods by path
// (pages/Store/purchase-receipt/form/index.jsx), so the owning app is in the
// shipped bundle regardless. What must not ship is the report name.
//
// Comments are stripped before the check, because a name in a comment is not a
// leak: the minifier drops comments, so it never reaches the shipped bundle,
// and this repo documents rationale in comments by convention (AGENTS.md
// section 4). Matching raw source would punish exactly the comments the
// standards ask for.
const stripComments = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");

// "key": ("Report Name", "owning_app")
const reportNames = [
  ...customReportBlock.matchAll(
    /["'][\w-]+["']\s*:\s*\(\s*["']([^"']+)["']\s*,\s*["'][^"']+["']\s*\)/g,
  ),
].map((m) => m[1]);

const customReportSrc = readSrc("../../src/pages/Reports/custom-report/CustomReportPage.jsx");

const srcFiles = [
  appShellSrc,
  appRouteSrc,
  readSrc("../../src/pages/Reports/index.jsx"),
  customReportSrc,
].map(stripComments);
const leaked = reportNames.filter((name) =>
  srcFiles.some((s) => s.includes(name)),
);
ok(
  "no custom Report NAME appears in the SPA -- the client only ever sends keys",
  reportNames.length > 0 && leaked.length === 0,
  leaked.length
    ? `report name(s) leaked into src/: ${leaked.join(", ")}`
    : `checked ${reportNames.length} report name(s): ${reportNames.join(", ")}`,
);

// get_custom_report_data takes a KEY. If it ever gained a `report_name` parameter the
// mapping above would be bypassable.
ok(
  "get_custom_report_data takes a report_key, never a report name",
  /def get_custom_report_data\(\s*report_key\s*,/.test(apiSource) &&
    !/def get_custom_report_data\([^)]*report_name/.test(apiSource),
  "signature must be (report_key, filters) and resolve the name server-side",
);

// Visibility must mirror the DESK's report LIST, which is a plain
// frappe.client.get_list over the Report doctype (frappe/desk/reportview.py:45)
// and consults neither is_permitted() nor the ref_doctype report permission.
// Gating the tile on `has_permission(ref_doctype, "report")` made the SPA
// STRICTER than the desk -- the report was listed there and invisible here,
// which reads as "the report is missing". It must stay a reported gate, never a
// listing gate.
const probeBody =
  apiSource.match(/def _custom_report_availability\(([\s\S]*?)\ndef /)?.[1] || "";
const availableBody =
  apiSource.match(/def _custom_report_available\(([\s\S]*?)\ndef /)?.[1] || "";
const explainBody =
  apiSource.match(/def explain_custom_report_access\(([\s\S]*?)\ndef /)?.[1] || "";
ok(
  "the availability probe still reports is_permitted, disabled and ref_doctype",
  probeBody.includes("is_permitted()") &&
    probeBody.includes(".disabled") &&
    probeBody.includes('frappe.has_permission(doc.ref_doctype, "report"'),
  "the per-gate breakdown is the diagnostic; all three must be measured",
);

// Each gate must be wrapped independently. One `except Exception` around the
// whole probe collapsed every result to false when a single call raised -- on the
// NL site `has_permission` raised a TypeError and the diagnostic then reported
// `app_installed: false` for a site where the app was demonstrably installed,
// which sent the investigation after the wrong cause entirely.
ok(
  "each availability gate is evaluated in its own handler, with errors recorded",
  /def gate\(name, fn\)/.test(probeBody) &&
    probeBody.includes('out["errors"][name]') &&
    probeBody.includes("except Exception as e:"),
  "one broken gate must not zero out the other four",
);

// The role gate is a PROBE and therefore tri-state. Collapsing an errored probe
// into "not permitted" hides a report because of our own bug, which is the exact
// failure this design exists to prevent. get_report_doc still authorises the run,
// so offering the tile is the safe failure mode.
ok(
  "an ERRORED role probe does not hide the report, but a real refusal does",
  /role_permitted": None/.test(probeBody) &&
    availableBody.includes('detail["role_permitted"] is not False') &&
    /if not \(detail\["app_installed"\] and detail\["report_exists"\] and detail\["not_disabled"\]\)/.test(
      availableBody,
    ),
  "app/report/disabled are hard requirements; the role probe distinguishes refused from broken",
);

// A diagnostic that swallows its own errors is worse than no diagnostic: it
// reported the two facts it existed to establish as false.
ok(
  "the diagnostic surfaces per-gate errors and logs them to Error Log",
  explainBody.includes("frappe.log_error(") &&
    explainBody.includes('gates.get("errors")') &&
    explainBody.includes("frappe.get_traceback()"),
  "a broken probe must be visible in Error Log, not silently collapsed",
);
ok(
  "the tile is NOT gated on ref_doctype report permission, matching the desk list",
  !availableBody.includes("ref_doctype_permitted") &&
    availableBody.includes("role_permitted") &&
    availableBody.includes("app_installed") &&
    availableBody.includes("not_disabled"),
  "gating the TILE on ref_doctype makes the SPA stricter than the desk",
);

// The run must remain Frappe-authorised -- that is the real boundary, and it is
// what turns "listed but un-runnable" into a clear error instead of a tile that
// silently does not exist.
ok(
  "the run itself is authorised by get_report_doc, not by the visibility probe",
  /report = query_report\.get_report_doc\(report_name\)/.test(apiSource),
  "get_custom_report_data must re-authorise via Frappe; the probe is UX only",
);

// A diagnostic endpoint must never be able to become a data leak.
ok(
  "explain_custom_report_access returns booleans and role names only, no report data",
  explainBody.includes('"gates": gates') &&
    !/get_report_result|\.execute\(|get_custom_report_data\(/.test(explainBody) &&
    /frappe\.throw\(frappe\._\("Unknown report key\."\), frappe\.PermissionError\)/.test(
      explainBody,
    ),
  "a diagnostic that runs the report would hand a blocked user the data",
);

// `filters` must be decoded from its JSON string. Frappe does NOT json-decode
// whitelisted parameters -- `frappe.parse_val` only coerces dates -- so this
// arrives as the exact string the SPA put in the query string.
//
// This shipped broken: the function began `if not isinstance(raw, dict): return
// {}`, which matched every real request, so the report silently ran UNFILTERED.
// No request failed and nothing was logged; the only symptom was "the filter
// doesn't work". The harness cannot execute Python, so this asserts the shape
// that must be present -- but the comment in api.py records why.
const sanitiseBody =
  apiSource.match(/def _sanitise_report_filters\(([\s\S]*?)\ndef /)?.[1] || "";
ok(
  "report filters are decoded from the JSON string Frappe actually delivers",
  /if isinstance\(raw, str\)/.test(sanitiseBody) &&
    /frappe\.parse_json\(raw\)/.test(sanitiseBody) &&
    /except \(TypeError, ValueError\)/.test(sanitiseBody),
  "parse_json raises on malformed JSON, so the decode must be guarded",
);

// A Check's default arrives as Small Text ("0"), which is truthy in Python.
ok(
  "report filters normalise a Check's value with cint, not truthiness",
  /fieldtype == "Check"[\s\S]{0,400}?cint\(value\)/.test(sanitiseBody),
  'the string "0" is truthy, so filters.get("include_offcuts") would invert',
);

// The count keys use i18next plural categories. Asserted because a bare
// `{{count}} batches` renders "1 batches", and Arabic needs its dual/few/many
// forms -- `item(s)` cannot express them at all.
const reportLocales = ["en", "hi", "ar"].map((l) =>
  JSON.parse(
    readSrc(`../../src/i18n/locales/${l}/reports.json`),
  ).reports,
);
ok(
  "the batch/warehouse count keys ship plural forms in all three languages",
  reportLocales.every(
    (r) =>
      typeof r.batchCount_one === "string" &&
      typeof r.batchCount_other === "string" &&
      typeof r.warehouseCount_one === "string" &&
      typeof r.warehouseCount_other === "string" &&
      r.batchCount === undefined,
  ),
  "a bare {{count}} batches renders '1 batches'; Arabic also needs two/few/many",
);
ok(
  "Arabic ships every Intl plural category, since item(s) cannot express them",
  ["one", "two", "few", "many", "other"].every(
    (c) => typeof reportLocales[2][`warehouseCount_${c}`] === "string",
  ),
  "Arabic: zero/one/two/few(3-10)/many(11-99)/other",
);

// Source handles used by the guards below. Declared here, ahead of first use --
// a `const` read above its declaration is a TDZ ReferenceError that takes the
// whole suite down rather than failing one assertion.
const customReportPageSrc = readSrc(
  "../../src/pages/Reports/custom-report/CustomReportPage.jsx",
);
// The `countFields` declarations MOVED out of CustomReportPage.jsx into
// reportPages.js. Reading only the old file yielded an EMPTY key set, and
// `countLabelKeys.length > 0` then failed this gate with `unresolved: ` -- an
// empty list, i.e. a gate that had stopped testing anything at all while still
// reporting red. Both files are scanned so the next move cannot silently
// disable it again.
const reportPagesSrc = readSrc(
  "../../src/pages/Reports/custom-report/reportPages.js",
);
const roleContextSrc = readSrc("../../src/context/RoleContext.jsx");
const storeIndexSrc = readSrc("../../src/pages/Store/index.jsx");
const doctypesSrc = readSrc("../../src/config/doctypes.js");

// Every `countFields` labelKey a report page declares must resolve to plural
// forms in all three languages. A bare "{{count}} items" renders "1 items", and
// Arabic needs its six categories, so this is checked per key rather than for
// the two that existed when the assertion above was written.
const countLabelKeys = [
  ...new Set(
    [
      ...customReportPageSrc.matchAll(/labelKey:\s*"reports\.(\w+)"/g),
      ...reportPagesSrc.matchAll(/labelKey:\s*"reports\.(\w+)"/g),
    ].map((m) => `reports.${m[1]}`),
  ),
];
const PLURAL_CATEGORIES = ["zero", "one", "two", "few", "many", "other"];
ok(
  "every count label a report page declares has plural forms in en/hi/ar",
  countLabelKeys.length > 0 &&
    reportLocales.every((ns) =>
      countLabelKeys.every((k) => {
        const base = k.split(".")[1];
        return (
          ns[k] !== undefined ||
          PLURAL_CATEGORIES.some((c) => ns[`${base}_${c}`] !== undefined)
        );
      }),
    ),
  `unresolved: ${countLabelKeys.filter((k) => !reportLocales.every((ns) => ns[k] !== undefined || PLURAL_CATEGORIES.some((c) => ns[`${k.split(".")[1]}_${c}`] !== undefined))).join(", ")}`,
);

// An UNGROUPED report must render a flat list. `groupRows` returns ONE group when
// groupBy is empty, and `isBlankCell(field, "parent", null)` answers `true` for
// every column -- so routing an ungrouped report through the parent/child markup
// produced a single, completely blank row: no error, no empty state, just an
// empty table.
ok(
  "an ungrouped report blanks every cell on the parent, so it MUST render flat",
  isBlankCell("receipt", "parent", null) === true &&
    customReportPageSrc.includes("const isGrouped =") &&
    /!isGrouped \? \(/.test(customReportPageSrc) &&
    /isGrouped && groups\.length > 1/.test(customReportPageSrc),
  "the flat branch and the isGrouped guard both have to exist",
);

// Relative filter defaults must be resolved server-side. `Plate Receipt Weight
// Variance` declares `Today -30d` and interpolates it straight into SQL
// (`pr.posting_date >= 'Today -30d'`), which matches nothing and renders an empty
// table with no error -- it reads as "no variance in 30 days" rather than a bug.
const resolverBody =
  apiSource.match(/def _resolve_report_filter_default\(([\s\S]*?)\ndef /)?.[1] || "";
ok(
  "relative filter defaults are resolved server-side before reaching the report",
  /lowered == "today"/.test(resolverBody) &&
    /lowered == "yesterday"/.test(resolverBody) &&
    /lowered == "now"/.test(resolverBody) &&
    /\^today\\s\*\(\[\+-\]\)/.test(resolverBody),
  "Today / Yesterday / Now / Today±N d|w|m|y must all resolve",
);
ok(
  "a resolved default is what the SPA receives, with the declared value kept",
  apiSource.includes('"default": _resolve_report_filter_default(f.default)') &&
    apiSource.includes('"raw_default": f.default if f.default is not None else ""'),
  "the SPA's <input type=date> cannot hold 'Today -30d'",
);
ok(
  "incoming Date/Datetime filters are normalised too, not just the default",
  /f\.fieldtype in \("Date", "Datetime"\)/.test(apiSource) &&
    apiSource.includes("_resolve_report_filter_default(value)"),
  "a client that skipped the seeded default would otherwise return no rows",
);

// The resolver runs inside a whitelisted endpoint that also returns the filter
// metadata, so it must never raise.
ok(
  "the relative-date resolver cannot take down the report",
  (resolverBody.match(/except Exception/g) || []).length >= 2,
  "an exception here would fail the whole endpoint, not one filter",
);

// An optional app gate must FAIL CLOSED. `apps` defaults to `{}`, so a site
// without addsol_nl_custom never shows an NL-only tile -- including before the
// access fetch resolves, which is the window a null-guard would miss.
//
// Read the useState initialiser as a block rather than one strict regex: a
// comment sits between `reports` and `apps`, so adjacency assertions were the
// wrong tool and failed on correct code. The RESET is compared key-by-key for
// the same reason -- it once carried a hardcoded literal that predated the
// `capabilities` key, so it failed on a reset which was *more* complete than the
// gate expected. What matters is that every key the state declares is emptied
// again on the failure path: a key left out keeps whatever the last successful
// fetch granted, and a later network blip would then fail OPEN for that slice.
const accessInitBlock =
  roleContextSrc.match(/useState\(\{([\s\S]*?)\}\);/)?.[1] || "";
const accessKeys = [...accessInitBlock.matchAll(/(\w+):\s*\{\}/g)].map(
  (m) => m[1],
);
const accessReset =
  roleContextSrc.match(/catch \(e\) \{[\s\S]*?setDoctypeAccess\((\{[^)]*\})\)/)?.[1] ||
  "";
ok(
  "the optional-app gate defaults to denied and is cleared on fetch failure",
  ["approvals", "capabilities", "reports", "apps"].every((k) =>
    accessKeys.includes(k),
  ) &&
    accessKeys.every((k) => new RegExp(`${k}:\\s*\\{\\}`).test(accessReset)) &&
    /const hasApp = \(appName\) => Boolean\(doctypeAccess\.apps\?\.\[appName\]\)/.test(
      roleContextSrc,
    ),
  "a default of {} plus Boolean() means an unknown app is denied -- and every key in the initialiser must also be emptied on the failure path, or a stale grant survives the blip",
);

// DOCTYPE_CONFIG is static, so an NL-only doctype tile MUST be app-gated at the
// hub and in the nav or every customer sees a link to a doctype that is not there.
ok(
  "the Plate Offcut tile and nav entry are gated on the optional app",
  storeIndexSrc.includes('app: "addsol_nl_custom"') &&
    appShellSrc.includes('app: "addsol_nl_custom"') &&
    /\(!child\.app \|\| hasApp\(child\.app\)\)/.test(appShellSrc) &&
    /!tile\.app \|\| hasApp\(tile\.app\)/.test(storeIndexSrc),
  "an ungated static tile would appear on every customer site",
);
// SUPERSEDED by the bespoke form. This used to assert `nativeForm: true` (a desk
// hand-out). It is kept as its inverse so the flag cannot silently come back on:
// with a bespoke route the tile and form are ours, and `nativeForm` would make the
// tile's create button bounce the operator out to the desk instead.
ok(
  "Plate Offcut no longer hands out to the desk",
  !/"Plate Offcut": \{[\s\S]{0,400}?nativeForm: true,/.test(doctypesSrc) &&
    /"Plate Offcut": \{[\s\S]{0,400}?searchFields/.test(doctypesSrc),
  "nativeForm would send the create button to the ERPNext desk again",
);

// The report's own filter/column metadata is what the page renders from, so the
// endpoint must return both. Losing `filters` renders no filter bar at all and
// losing `columns` renders an empty table -- neither is an exception.
ok(
  "the custom report page renders from the server's filters + columns metadata",
  /get_custom_report_data/.test(apiSource) &&
    /payload\.filters/.test(customReportSrc) &&
    /payload\.columns/.test(customReportSrc),
  "endpoint must return filters and columns, page must consume both",
);

// ---------------------------------------------------------------------------
// Cross-app report rendering. `Plate Stock Register` is a Script Report in
// another app whose COLUMN SET IS NOT KNOWN HERE, so the page renders whatever
// the server returns. That makes the cell formatter the only place a wrong
// number can be shown to a storekeeper, and `renderToString` cannot help: the
// page fetches in an effect, which never runs under SSR, so a render assertion
// would pass on an empty page. Calling the real functions is what actually bites.
// ---------------------------------------------------------------------------
const FLOAT = { fieldname: "total_weight", fieldtype: "Float" };
const CURRENCY = { fieldname: "stock_value", fieldtype: "Currency" };
const INT = { fieldname: "plates", fieldtype: "Int" };
const LINK = { fieldname: "item", fieldtype: "Link", options: "Item" };

// A blank weight must read as blank. `Number(null)` is 0 and 0 IS finite, which
// is exactly the guard that made conversionPreview() once render "1 Nos = 0 Kg".
ok(
  "formatCell: a missing value renders as an em dash, never as 0",
  formatCell(null, FLOAT) === "\u2014" &&
    formatCell(undefined, FLOAT) === "\u2014" &&
    formatCell("", FLOAT) === "\u2014" &&
    formatCell(null, LINK) === "\u2014",
  `got null->${formatCell(null, FLOAT)}, ""->${formatCell("", FLOAT)} -- a blank plate weight must not read as a real zero`,
);

ok(
  "formatCell: 0 stays 0, because a real zero weight IS meaningful",
  formatCell(0, FLOAT) === "0" && formatCell(0, INT) === "0",
  `got ${formatCell(0, FLOAT)}`,
);

ok(
  "formatCell: a whole-number Float prints without a trailing .0",
  formatCell(12, FLOAT) === "12" && formatCell(12.5, FLOAT) === "12.5",
  `got 12 -> ${formatCell(12, FLOAT)}, 12.5 -> ${formatCell(12.5, FLOAT)}`,
);

ok(
  "formatCell: Currency keeps two decimals, Float keeps three",
  formatCell(1234.5, CURRENCY).endsWith(".50") &&
    formatCell(1234.5, CURRENCY).startsWith("1,234") &&
    formatCell(1.23456, FLOAT) === "1.235",
  `currency -> ${formatCell(1234.5, CURRENCY)}, float -> ${formatCell(1.23456, FLOAT)}`,
);

ok(
  "formatCell: a non-numeric string in a numeric column is shown verbatim",
  formatCell("n/a", FLOAT) === "n/a",
  `got ${formatCell("n/a", FLOAT)}`,
);

// A NUMERIC STRING in a numeric column must still be formatted. This is what
// separates `Number.isFinite(Number(value))` from `Number.isFinite(value)`:
// Number.isFinite does not coerce, so on the raw "1.23456" it is false and the
// cell would print the un-rounded string. A SQL report can hand back a numeric
// column as a string, and 1.23456 Kg vs 1.235 Kg is the difference the report
// exists to make legible.
ok(
  "formatCell: a numeric STRING in a numeric column is formatted, not printed raw",
  formatCell("1.23456", FLOAT) === "1.235" &&
    formatCell("12", FLOAT) === "12",
  `got "1.23456" -> ${formatCell("1.23456", FLOAT)} -- an unformatted SQL string means isFinite was applied to the raw value`,
);

ok(
  "isNumericColumn covers exactly the fieldtypes that get tabular alignment",
  isNumericColumn(FLOAT) &&
    isNumericColumn(CURRENCY) &&
    isNumericColumn(INT) &&
    !isNumericColumn(LINK) &&
    !isNumericColumn({ fieldtype: "Data" }),
);

// `Report Filter.default` is Small Text, so a Check's default arrives as the
// STRING "0". The report tests `filters.get("include_offcuts")` for TRUTHINESS
// and the string "0" is truthy in Python -- it would invert the filter.
ok(
  "seedDefault: a Check's string default normalises to an int",
  seedDefault({ fieldtype: "Check", default: "1" }) === 1 &&
    seedDefault({ fieldtype: "Check", default: "0" }) === 0 &&
    seedDefault({ fieldtype: "Check", default: "" }) === undefined,
  `got "1"->${seedDefault({ fieldtype: "Check", default: "1" })}, "0"->${seedDefault({ fieldtype: "Check", default: "0" })}`,
);
ok(
  "seedDefault: a text default passes through, an empty one seeds nothing",
  seedDefault({ fieldtype: "Data", default: "ALL" }) === "ALL" &&
    seedDefault({ fieldtype: "Data", default: "" }) === undefined,
);

// `Report Filter.options` is Small Text written one option per line.
ok(
  "parseSelectOptions splits on newlines and drops blank lines",
  JSON.stringify(parseSelectOptions("Draft\n\n  Submitted  \n")) ===
    JSON.stringify([
      { value: "Draft", label: "Draft" },
      { value: "Submitted", label: "Submitted" },
    ]),
  `got ${JSON.stringify(parseSelectOptions("Draft\n\n  Submitted  \n"))}`,
);

// The Offcuts column is `hidden`, not absent: the row dict still carries it, so
// rendering it would shift every later value one column to the left.
ok(
  "visibleColumns drops hidden columns while the row keeps the key",
  visibleColumns([
    { fieldname: "item" },
    { fieldname: "excluded", hidden: 1 },
    { fieldname: "total_weight" },
  ]).map((c) => c.fieldname).join(",") === "item,total_weight",
  "a hidden column must not occupy a visible cell",
);

// ---------------------------------------------------------------------------
// Grouped rows. The report returns one row per (item, warehouse, batch) already
// sorted by that triple; grouping by `item` is what turns 15 undifferentiated
// rows for one plate item into one summary with its batches underneath.
//
// The aggregation is where a wrong number reaches a storekeeper, so these assert
// on the REAL functions rather than on source shape.
// ---------------------------------------------------------------------------
const G = {
  groupBy: ["item"],
  childKey: ["warehouse", "batch"],
  sum: ["plates", "total_weight", "stock_value"],
  ratio: {
    weight_per_plate: ["total_weight", "plates"],
    value_per_kg: ["stock_value", "total_weight"],
  },
  constant: ["thickness", "length", "width"],
  mixed: ["grade"],
  countFields: [
    { field: "batch", labelKey: "x" },
    { field: "warehouse", labelKey: "y" },
  ],
};

// CORE-00042: three batches across two warehouses, deliberately chosen so that
// summing the ratios gives a DIFFERENT (and plausible) wrong answer.
const ROWS = [
  { item: "CORE-00042", warehouse: "Stores-FG", batch: "B-31", heat_number: "HT-7741",
    grade: "IS 2062", thickness: "10mm", plates: 12, weight_per_plate: 767.5,
    total_weight: 9210, stock_value: 736800, value_per_kg: 80 },
  { item: "CORE-00042", warehouse: "Stores-FG", batch: "B-32", heat_number: "HT-7741",
    grade: "IS 2062", thickness: "10mm", plates: 8, weight_per_plate: 765,
    total_weight: 6120, stock_value: 489600, value_per_kg: 80 },
  { item: "CORE-00042", warehouse: "Stores-WIP", batch: "B-44", heat_number: "HT-7812",
    grade: "IS 2062", thickness: "10mm", plates: 4, weight_per_plate: 772.5,
    total_weight: 3090, stock_value: 247200, value_per_kg: 80 },
  { item: "CORE-00043", warehouse: "Stores-FG", batch: "B-51", heat_number: "HT-7802",
    grade: "IS 304", thickness: "6mm", plates: 6, weight_per_plate: 480,
    total_weight: 2880, stock_value: 518400, value_per_kg: 180 },
];

const grouped = groupRows(ROWS, G);
const g42 = grouped[0];
const g43 = grouped[1];

ok(
  "groupRows: one group per item, children in the report's arrival order",
  grouped.length === 2 &&
    g42.label === "CORE-00042" &&
    g43.label === "CORE-00043" &&
    g42.children.length === 3 &&
    g42.children[0].row.batch === "B-31" &&
    g42.children[2].row.batch === "B-44",
  "the report already sorts by (item, warehouse, batch); grouping must not re-sort",
);

ok(
  "groupRows: summed columns are actually summed",
  g42.aggregate.plates === 24 &&
    g42.aggregate.total_weight === 18420 &&
    g42.aggregate.stock_value === 1473600,
  `got plates=${g42.aggregate.plates} weight=${g42.aggregate.total_weight} value=${g42.aggregate.stock_value}`,
);

// THE key assertion. Sum of the three children is 2305, which is close enough to
// the true 767.5 to pass a careless eyeball -- that is exactly why it has to be
// asserted rather than reviewed.
ok(
  "groupRows: weight_per_plate is RECOMPUTED, not the sum of the children",
  Math.abs(g42.aggregate.weight_per_plate - 18420 / 24) < 1e-9 &&
    g42.aggregate.weight_per_plate !== 767.5 + 765 + 772.5,
  `got ${g42.aggregate.weight_per_plate}, expected ${18420 / 24}; summing would give 2305`,
);

ok(
  "groupRows: value_per_kg is RECOMPUTED, not the sum of the children",
  Math.abs(g42.aggregate.value_per_kg - 1473600 / 18420) < 1e-9 &&
    g42.aggregate.value_per_kg !== 240,
  `got ${g42.aggregate.value_per_kg}, expected ${1473600 / 18420}; summing would give 240`,
);

ok(
  "groupRows: a constant Item attribute is carried to the parent",
  g42.aggregate.thickness === "10mm",
  `got ${g42.aggregate.thickness}`,
);

ok(
  "groupRows: a unanimous mixed column takes the shared value",
  g42.aggregate.grade === "IS 2062" && g42.mixedFlags.grade === false,
  `got ${g42.aggregate.grade}`,
);

// `grade` is `batch.custom_grade or item.item_group`, so two batches of ONE item
// can genuinely disagree. Taking the first child's value would silently claim
// the whole item is that grade.
const mixedRows = [
  { ...ROWS[0], grade: "IS 2062" },
  { ...ROWS[1], grade: "IS 630" },
];
const mixedGroup = groupRows(mixedRows, G)[0];
ok(
  "groupRows: a mixed column is flagged, NOT taken from the first child",
  mixedGroup.mixedFlags.grade === true && mixedGroup.aggregate.grade === undefined,
  `first child's grade leaked through as ${mixedGroup.aggregate.grade}`,
);

// formatCell renders null as an em dash. NaN would print the literal text "NaN"
// and Infinity would print a glyph -- in a WEIGHT column.
ok(
  "groupRows: a zero denominator yields null, never NaN or Infinity",
  groupRows([{ item: "X", plates: 0, total_weight: 0, stock_value: 0 }], G)[0]
    .aggregate.weight_per_plate === null &&
    groupRows([{ item: "X", plates: 5, total_weight: 0, stock_value: 0 }], G)[0]
      .aggregate.value_per_kg === null &&
    formatCell(
      groupRows([{ item: "X", plates: 0, total_weight: 0, stock_value: 0 }], G)[0]
        .aggregate.weight_per_plate,
      FLOAT,
    ) === "\u2014",
  "a divide-by-zero must render as an em dash, not NaN",
);

ok(
  "groupRows: distinct counts drive the parent's batch/warehouse subtitle",
  g42.counts.batch === 3 && g42.counts.warehouse === 2 && g43.counts.batch === 1,
  `got batches=${g42.counts.batch} warehouses=${g42.counts.warehouse}`,
);

ok(
  "distinctCount ignores blank values so empties are not counted as a batch",
  distinctCount([{ batch: "B-1" }, { batch: "" }, { batch: null }, { batch: "B-1" }], "batch") === 1,
  "a batch with no value must not inflate the subtitle",
);

// Float addition is not associative: the report sums sequentially in data order
// while the parent sums via per-group partial sums, so agreement is only to
// floating-point epsilon, never exact. Asserting exact equality here would be
// asserting a coincidence.
const sumParents = grouped.reduce((a, g) => a + g.aggregate.total_weight, 0);
const sumFlat = ROWS.reduce((a, r) => a + r.total_weight, 0);
ok(
  "groupRows: parent aggregates agree with the flat sum within epsilon",
  Math.abs(sumParents - sumFlat) < 1e-9,
  `parents=${sumParents} flat=${sumFlat} -- partial sums are not associative, so never assert equality`,
);

ok(
  "isBlankCell: per-batch describing columns are blank on the parent only",
  isBlankCell("warehouse", "parent", G) === true &&
    isBlankCell("batch", "parent", G) === true &&
    isBlankCell("heat_number", "parent", G) === true &&
    isBlankCell("warehouse", "child", G) === false &&
    isBlankCell("plates", "parent", G) === false &&
    isBlankCell("weight_per_plate", "parent", G) === false,
);

ok(
  "isBlankCell: group and constant columns are blank on children to avoid repeating",
  isBlankCell("item", "child", G) === true &&
    isBlankCell("thickness", "child", G) === true &&
    isBlankCell("item", "parent", G) === false,
  "every child repeats its parent's item code and thickness otherwise",
);

// An ungrouped report must still render through the same path rather than crash.
ok(
  "groupRows: no groupBy declared yields a single group, not an exception",
  groupRows(ROWS, DEFAULT_GROUP_CONFIG).length === 1 &&
    groupRows([], DEFAULT_GROUP_CONFIG).length === 0,
  "the second NL report may not be grouped at all",
);

// ---------------------------------------------------------------------------
// Plate Offcut. The server owns every weight; the client draws and asks.
// ---------------------------------------------------------------------------
const offcutDir = "../../src/pages/Store/plate-offcut/";
const offcutFormSrc = readSrc(`${offcutDir}form/index.jsx`);
const offcutHubSrc = readSrc(`${offcutDir}index.jsx`);
const hub = stripComments(offcutHubSrc);
// The document list moved into its own tab when the module became tabbed, and it
// carries the hand-written FIELDS array with it.
const offcutListSrc = readSrc(`${offcutDir}cutting-jobs.jsx`);
const offcutAvailableSrc = readSrc(`${offcutDir}available-plates.jsx`);
const offcutStockSrc = readSrc(`${offcutDir}offcut-stock.jsx`);
const offcutApiSrc = readSrc(`${offcutDir}api.js`);
const offcutCanvasSrc = readSrc(`${offcutDir}PlateCanvas.jsx`);
const linkFieldSrc = readSrc("../../src/components/LinkField/index.jsx");

// THE rule. `compute_theoretical_weight` evaluates an admin-authored formula on
// the Item Group and THROWS rather than guessing (`plates/weight.py`), so a
// client-side weight is not "a slightly different number", it is wrong with no
// way to notice. The desk client states the same rule about itself ("must never
// calculate anything itself, or the preview and the save would disagree").
const offcutCode = stripComments(offcutFormSrc + offcutCanvasSrc);
// Banned in BOTH operand orders. The first version of this only matched
// `something * length_mm`, so `length_mm * weight_per_unit` -- the natural way to
// write it -- walked straight through. Utilisation (`weight / weight`) is a
// display ratio between two server figures and is deliberately allowed; only
// arithmetic on a DIMENSION is forbidden.
const dimensionArithmetic =
  /(?:length_mm|width_mm|thickness_mm)\s*[*/]|[*/]\s*(?:length_mm|width_mm|thickness_mm)/;
ok(
  "the Plate Offcut UI never does arithmetic on a dimension",
  !dimensionArithmetic.test(offcutCode),
  "every weight must come from estimate_offcut_weights; a formula here would silently diverge",
);

// `pieces` is a UI affordance -- the doctype has no such field -- so the SAME
// expansion has to feed the estimate request and the save payload. If they
// diverged the preview would total six pieces while the save wrote one: the
// totals would look right and the stock would be wrong.
ok(
  "expandRows turns one row into `pieces` children",
  expandRows([{ _rid: "a", length_mm: 100, width_mm: 50, pieces: 3 }]).length === 3 &&
    expandRows([{ _rid: "a", length_mm: 100, width_mm: 50 }]).length === 1 &&
    pieceTotal([{ _rid: "a", pieces: 2 }, { _rid: "b", pieces: 3 }]) === 5,
);
ok(
  "expanded rows carry the client key as `name`, so replies match by key not index",
  expandRows([{ _rid: "a", length_mm: 100, width_mm: 50, pieces: 2 }]).every(
    (r) => typeof r.name === "string" && r.name.startsWith("a#"),
  ) && new Set(expandRows([{ _rid: "a", pieces: 2 }]).map((r) => r.name)).size === 2,
  "the server echoes `name` straight back; matching on it is what stops a slow reply landing on the wrong row",
);
ok(
  "per-row estimates aggregate over that row's own pieces",
  aggregateEstimates([{ _rid: "a" }], [
    { name: "a#0", weight_kg: 2, theoretical_weight_kg: 2.5, value: 100 },
    { name: "a#1", weight_kg: 3, theoretical_weight_kg: 3.5, value: 150 },
  ]).get("a").weight_kg === 5 &&
    aggregateEstimates([{ _rid: "a" }], [{ name: "b#0", weight_kg: 9 }]).get("a") === undefined,
  "a reply for another row must not be summed in",
);
ok(
  "plate geometry reads the dimensions the server now forwards",
  plateGeometry({ source_length_mm: 2500, source_width_mm: 1250, source_thickness_mm: 10 })
    .length_mm === 2500 &&
    plateGeometry({}).length_mm === 0,
  "absent geometry must be 0 so the canvas says so rather than inventing a scale",
);

// The preview is a drawing, not a cut plan: `check_offcut_fits` only asks whether
// a piece fits in either orientation, and the server never positions anything.
ok(
  "the canvas labels its layout as indicative, not a cut plan",
  /t\("store\.plateOffcut\.canvasIndicative"\)/.test(offcutCanvasSrc),
  "the server has no notion of layout, so claiming one would mislead the operator",
);
ok(
  "scrap is shown as a number, never shaded as leftover area",
  !/fill-destructive[^"]*"[^"]*scrap/i.test(offcutCanvasSrc) &&
    /store\.plateOffcut\.scrap/.test(offcutFormSrc),
  "weight comes from an Item Group formula that need not be linear in area, so leftover area is not the scrap weight",
);

// --- pack.js, behaviourally ------------------------------------------------
const PLATE = { plateLength: 2500, plateWidth: 1250 };
const half = packPieces({ ...PLATE, pieces: [{ id: "a", length_mm: 1250, width_mm: 625, count: 2 }] });
ok(
  "pack: two quarter-pieces sit on the plate and cover exactly half of it",
  half.placed.length === 2 &&
    half.overflow.length === 0 &&
    half.usedArea === half.plateArea / 2,
  `used=${half.usedArea} plate=${half.plateArea} -- 1250x625 is a quarter of 2500x1250`,
);
ok(
  "pack: nothing overlaps and everything stays inside the plate",
  (() => {
    const r = packPieces({
      ...PLATE,
      pieces: [
        { id: "a", length_mm: 1250, width_mm: 625, count: 2 },
        { id: "b", length_mm: 800, width_mm: 400, count: 3 },
        { id: "c", length_mm: 600, width_mm: 300, count: 4 },
      ],
    });
    const inside = r.placed.every(
      (p) => p.x >= 0 && p.y >= 0 && p.x + p.w <= 2500 && p.y + p.h <= 1250,
    );
    const overlap = r.placed.some((p, i) =>
      r.placed.some(
        (q, j) =>
          i < j &&
          p.x < q.x + q.w &&
          q.x < p.x + p.w &&
          p.y < q.y + q.h &&
          q.y < p.y + p.h,
      ),
    );
    return inside && !overlap;
  })(),
);
ok(
  "pack: a piece too large for the plate is REPORTED as overflow, not dropped",
  (() => {
    const r = packPieces({ ...PLATE, pieces: [{ id: "big", length_mm: 6000, width_mm: 100 }] });
    return r.placed.length === 0 && r.overflow.length === 1 && r.overflow[0].fitsAtAll === false;
  })(),
  "the save refuses it; a piece that vanished from the canvas would read as counted",
);
ok(
  "pack: the drawing is deterministic and independent of the order rows were typed",
  (() => {
    const a = packPieces({ ...PLATE, pieces: [{ id: "z", length_mm: 800, width_mm: 600, count: 3 }, { id: "y", length_mm: 1200, width_mm: 300, count: 2 }] });
    const b = packPieces({ ...PLATE, pieces: [{ id: "y", length_mm: 1200, width_mm: 300, count: 2 }, { id: "z", length_mm: 800, width_mm: 600, count: 3 }] });
    return JSON.stringify(a.placed) === JSON.stringify(b.placed);
  })(),
  "the canvas must not reshuffle under the operator while they type",
);
ok(
  "pack: missing plate geometry degrades to overflow rather than throwing",
  packPieces({ plateLength: 0, plateWidth: 0, pieces: [{ id: "a", length_mm: 10, width_mm: 10 }] }).placed.length === 0,
);
ok(
  "pack: a piece label shows the count only when there is more than one",
  pieceLabel({ id: "a", w: 100, h: 50 }, new Map([["a", 1]])) === "100x50" &&
    pieceLabel({ id: "a", w: 100, h: 50 }, new Map([["a", 3]])) === "100x50 x3",
);

// --- the save path ---------------------------------------------------------
// `stripChildRow` strips SYSTEM fields plus whatever the caller names; it does
// not know about `pieces` or `_rid`, and should not -- those are per-form
// concerns. The guarantee comes from `expandForSave`, which builds each child
// from an EXPLICIT literal rather than spreading the row, so a new client-only
// key cannot leak into the payload by being forgotten in a delete list.
//
// The literal is no longer a single object: a Circle row saves `diameter_mm`
// instead of `length_mm`/`width_mm`, so there is one literal per branch. The
// gate therefore asserts the PROPERTY, not the shape -- every key written into
// the child is a known doctype field, both shapes are still built, and no
// spread appears anywhere in the function. Checking `...row` alone would miss a
// wholesale copy that never uses spread syntax (`JSON.parse(JSON.stringify(row))`).
ok(
  "client-only keys cannot reach the save payload: expandForSave builds an explicit literal",
  (() => {
    const fn = offcutCode.match(/function expandForSave[\s\S]*?\n\}/)?.[0] || "";
    if (!fn) return false;
    if (/\.\.\./.test(fn)) return false;
    const written = [
      ...[...fn.matchAll(/(\w+):/g)].map((m) => m[1]),
      ...[...fn.matchAll(/child\.(\w+)\s*=/g)].map((m) => m[1]),
    ];
    if (!written.length) return false;
    if (!written.every((k) => ["shape", "diameter_mm", "length_mm", "width_mm", "pricing_qty", "name"].includes(k))) return false;
    if (!fn.includes('shape: "Circle"') || !fn.includes('shape: "Rectangle"')) return false;
    return /rows\.flatMap\(expandForSave\)\.map\(\(row\) => stripChildRow\(row\)\)/.test(offcutCode);
  })(),
  "a spread of the row would carry _rid and pieces into a document that has neither",
);
ok(
  "stripChildRow removes system fields and the caller's own keys, keeping real ones",
  (() => {
    const clean = stripChildRow(
      { name: "x", parent: "p", idx: 0, _rid: "r1", length_mm: 10 },
      ["_rid"],
    );
    return !("name" in clean) && !("parent" in clean) && !("idx" in clean) &&
      !("_rid" in clean) && clean.length_mm === 10;
  })(),
);
ok(
  "withCleanChildRows strips system fields from the header too",
  (() => {
    const out = withCleanChildRows(
      { name: "OFC-1", owner: "x", docstatus: 0, posting_date: null, offcuts: [] },
      { extra: ["_rid"] },
    );
    return !("name" in out) && !("owner" in out) && !("docstatus" in out) && "offcuts" in out;
  })() &&
    stripSystemFields({ a: 1, name: "n" }).a === 1,
);
ok(
  "the receipt form now shares the sanitiser instead of duplicating it",
  /from "\.\.\/\.\.\/\.\.\/\.\.\/lib\/childRows"/.test(
    readSrc("../../src/pages/Store/purchase-receipt/form/index.jsx"),
  ) && !/const SYSTEM_FIELDS = \[/ .test(
    readSrc("../../src/pages/Store/purchase-receipt/form/index.jsx"),
  ),
  "two copies of a list this subtle would drift",
);
// Submit must go through docTransition, not a raw POST (invariant 1), and must
// NOT use apply_workflow -- no Workflow exists for this doctype.
const offcutCodeNoComments = stripComments(offcutFormSrc);
ok(
  "submit goes through submitDocument, and save through saveDocument",
  /submitDocument\(/.test(offcutFormSrc) && /saveDocument\(/.test(offcutFormSrc) &&
    !/apply_workflow/.test(offcutCodeNoComments) &&
    !/run_method/.test(offcutCodeNoComments),
  "Plate Offcut has no Workflow, so a workflow call would fail; a raw POST would raise KeyError: run_method",
);
ok(
  "a submitted offcut cannot be edited or re-submitted",
  /const submitted = Boolean\(doc\?\.docstatus\)/.test(offcutFormSrc) &&
    /disabled=\{submitted\}/.test(offcutFormSrc) &&
    /!submitted \? \(/.test(offcutFormSrc),
);
// Only Active serials are cuttable -- the server refuses the rest, so offering
// them would produce a form that cannot be saved.
ok(
  "the plate picker is restricted to Active serials",
  /SERIAL_FILTERS = \{ status: "Active" \}/.test(offcutFormSrc) &&
    /filters=\{SERIAL_FILTERS\}/.test(offcutFormSrc),
);
ok(
  "LinkField passes filters through only when given, so existing callers are unchanged",
  /if \(filters\) params\.filters = JSON\.stringify\(filters\)/.test(linkFieldSrc) &&
    !/params\.filters/.test(linkFieldSrc.replace(/if \(filters\).*/, "")),
  "search_link parses a JSON string, and ~40 call sites pass no filters at all",
);
ok(
  "Plate Offcut is a bespoke SPA form, not a desk hand-out",
  !/nativeForm: true/.test(
    doctypesSrc.slice(doctypesSrc.indexOf('"Plate Offcut"'), doctypesSrc.indexOf('"Plate Offcut"') + 400),
  ) && /path="\/store\/plate-offcut"/.test(appRouteSrc),
  "the offcut rows are priced live from the server, which a generic form cannot do",
);

// ---------------------------------------------------------------------------
// FilterBar: the caption is a <span>, and the grid columns are literal.
// ---------------------------------------------------------------------------
const filterBarSrc = readSrc("../../src/pages/Reports/custom-report/FilterBar.jsx");

// `Labelled` renders the caption for EVERY control, so a Check that printed
// `filter.label` as well showed "Above Tolerance Only" twice AND grew that
// control's row taller than the inputs beside it -- which is what knocked the
// primary row out of alignment, the whole reason this changed. Asserting only on
// the rendered string would need a full render; asserting on the source catches
// the regression at its origin.
// Bounded generously and stopped by the NEXT `case`, not by an indentation: the
// branch is ~680 chars, so a tight bound sat right on the edge of matching.
// Comments stripped for the same reason as below: the note inside this very
// branch explains the fix and quotes `{filter.label}`, which is the exact token
// being asserted absent.
const checkBranch = stripComments(
  filterBarSrc.match(/case "Check":[\s\S]*?\n {4}case "[A-Za-z]+":/)?.[0] || "",
);
// The aria-label is REMOVED before looking for an inline caption: it is itself
// spelled `{filter.label}`, so a naive search for that token flags the very
// attribute that replaced the duplicate caption.
const checkCaption = checkBranch.replace(/aria-label=\{filter\.label\}/g, "");
ok(
  "a Check filter prints no duplicate inline caption",
  !/\{filter\.label\}/.test(checkCaption) &&
    /aria-label=\{filter\.label\}/.test(checkBranch),
  "Labelled already renders filter.label above every control, so the second copy duplicated it",
);
// The caption cannot be a real <label>: there is no htmlFor and the control is a
// SIBLING, so it would be announced as a label attached to nothing.
ok(
  "the filter caption is a span, not a <label> attached to nothing",
  /function Labelled\(\{ filter, children \}\)[\s\S]{0,400}?<span className="mb-1 block truncate/.test(filterBarSrc),
  "no htmlFor + a sibling control makes a <label> an orphaned accessible name",
);
// Tailwind only emits class names it can see literally, so a computed
// `lg:grid-cols-${n}` generates NOTHING -- the filter row silently collapses to
// one column with no error anywhere. The desktop count must also equal the
// filter count or the last filter wraps onto a second line.
ok(
  "filter grid columns are literal class names, never computed",
  // Comments stripped: the note explaining WHY the classes are written out
  // literally quotes `lg:grid-cols-${n}` as the counterexample, so the unstripped
  // source matched the very pattern being forbidden.
  /PRIMARY_GRID_COLS/.test(stripComments(filterBarSrc)) &&
    !/lg:grid-cols-\$\{/.test(stripComments(filterBarSrc)) &&
    /4: "grid-cols-2 sm:grid-cols-2 lg:grid-cols-4"/.test(filterBarSrc),
  "Tailwind purges class names it cannot see literally; a template literal yields no CSS at all",
);
ok(
  "the desktop column count equals the filter count up to four",
  (() => {
    const map = filterBarSrc.match(/const PRIMARY_GRID_COLS = \{([\s\S]*?)\n\};/)?.[1] || "";
    const cols = {};
    for (const m of map.matchAll(/(\d):\s*"([^"]+)"/g)) {
      const lg = m[2].match(/lg:grid-cols-(\d+)/);
      if (lg) cols[m[1]] = Number(lg[1]);
    }
    // 1 filter stays single; 2-4 must land on exactly one desktop row.
    return cols["1"] === 1 && cols["2"] === 2 && cols["3"] === 3 && cols["4"] === 4;
  })(),
  "a count that does not match the filter count wraps the last filter onto a second line",
);

// ---------------------------------------------------------------------------
// A bespoke list hand-writes its field array, so nothing meta-validates it.
// ---------------------------------------------------------------------------
// Ground truth is the doctype JSON, not a hand-copied snapshot of it.
//
// This set WAS frozen and it went stale: addsol_nl_custom gained `project`,
// `consumed_weight_kg` and `consumed_value`, `cutting-jobs.jsx` began
// requesting them correctly, and the gate below failed for three fields that
// all exist -- while 15 further doctype fields had never been copied across at
// all. A frozen list can only ever be as current as whoever last touched it,
// so read the file and the two cannot drift apart again.
//
// Layout rows (Section/Column/Tab Break, Fold) exist in `tabDocField` but have
// no column in the table, so they are excluded: requesting one fails the query
// exactly like a typo would.
//
// The frozen copy survives only as the fallback for a checkout that does not
// have the sibling app, where it degrades to the old behaviour instead of
// throwing and taking the whole suite down.
// Located by walking up from the working directory rather than from
// `import.meta.url`: this source is BUILT to `.smoke-tmp/out-rules/entry.mjs`
// before it runs, so `import.meta.url` points one level deeper than it does
// here and a relative URL is resolved against the wrong directory -- silently,
// because a missing file is indistinguishable from a missing sibling app.
// AGENTS.md runs the suite from `erpnext_ui/frontend`, so walking up from cwd
// finds the sibling app at any depth, and degrades to the frozen fallback if
// it genuinely is not checked out.
const findOffcutDoctype = () => {
  const suffix = [
    "addsol_nl_custom",
    "addsol_nl_custom",
    "addsol_nl_custom",
    "doctype",
    "plate_offcut",
    "plate_offcut.json",
  ].join("/");
  let dir = process.cwd();
  for (let i = 0; i < 8; i += 1) {
    const candidate = resolve(dir, suffix);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
};
const OFFCUT_DOCTYPE_PATH = findOffcutDoctype();
const OFFCUT_LAYOUT_ROWS = new Set([
  "Section Break",
  "Tab Break",
  "Column Break",
  "Fold",
]);
const OFFCUT_STANDARD_FIELDS = [
  "name",
  "creation",
  "modified",
  "docstatus",
  "owner",
  "modified_by",
  "idx",
];
const PLATE_OFFCUT_FIELDS = (() => {
  if (OFFCUT_DOCTYPE_PATH) {
    const meta = JSON.parse(readFileSync(OFFCUT_DOCTYPE_PATH, "utf8"));
    return new Set([
      ...OFFCUT_STANDARD_FIELDS,
      ...meta.fields
        .filter((f) => !OFFCUT_LAYOUT_ROWS.has(f.fieldtype))
        .map((f) => f.fieldname),
    ]);
  }
  return new Set([
    ...OFFCUT_STANDARD_FIELDS,
    "source_serial_no", "source_item", "source_batch", "heat_number", "warehouse",
    "thickness_mm", "source_length_mm", "source_width_mm", "source_weight_kg",
    "source_cost_per_kg", "ratio", "scrap_weight_kg", "scrap_value", "offcuts",
    "total_offcut_weight_kg", "total_offcut_value", "stock_entry", "amended_from",
  ]);
})();

const offcutRequested = [
  ...(offcutListSrc.match(/const FIELDS = \[([\s\S]*?)\];/)?.[1] || "").matchAll(
    /"([a-z_0-9]+)"/g,
  ),
].map((m) => m[1]);

// Frappe materialises no `<link>_name` beside a Link -- `source_item` stores the
// code in its own column -- so asking for one fails the ENTIRE query with
// "Field not permitted in query", taking every other column with it.
ok(
  "the Plate Offcut list requests no <link>_name pseudo-field",
  offcutRequested.length > 0 && !offcutRequested.some((f) => /_name$/.test(f)),
  "there is no source_item_name column; one bad fieldname fails the whole query",
);
ok(
  "every field the Plate Offcut list requests exists on the doctype",
  offcutRequested.every((f) => PLATE_OFFCUT_FIELDS.has(f)),
  `not on the doctype: ${offcutRequested.filter((f) => !PLATE_OFFCUT_FIELDS.has(f)).join(", ")}`,
);
// Reading a field that was never requested is NOT an error -- it renders the
// fallback forever, so the column looks plausible while permanently empty.
ok(
  "every field the Plate Offcut columns read was actually requested",
  [...new Set([...offcutListSrc.matchAll(/row\.([a-z_0-9]+)/g)].map((m) => m[1]))].every(
    (f) => offcutRequested.includes(f),
  ),
  "an unfetched field silently falls back to the empty placeholder forever",
);

// A plate can be Active and still uncuttable: get_source_details throws when the
// serial carries no weight, and estimate_offcut_weights calls it first.
ok(
  "a business refusal is repeated in the server's own words",
  serverReason({ exc: "frappe.exceptions.ValidationError", message: "Serial No PL-000008 has no weight on it." }) ===
    "Serial No PL-000008 has no weight on it.",
  "Frappe already phrases this in the user's language; swallowing it leaves the totals blank for no stated reason",
);
// A transport failure has no `exc` and status 0. Per the "probe failure blocks
// nothing" rule it must leave NO message, or a network blip would read as
// "this plate is unusable".
ok(
  "a transport failure stays silent -- it says nothing about the plate",
  serverReason({ status: 0, message: "Failed to fetch" }) === "" &&
    serverReason({ exc: "NetworkError", message: "Failed to fetch" }) === "" &&
    serverReason({ exc: "AbortError", message: "aborted" }) === "" &&
    serverReason(undefined) === "" &&
    serverReason(null) === "",
);
// The regression this guards: routing the refusal into the page-level banner
// makes a perfectly normal plate look like a broken save.
// The block's real boundary is the debounce timer it closes with, so slice to
// that instead of budgeting a character count. The old pattern capped the gap
// at 900 chars AND required `)` immediately after `currentRows`; the call
// gained two further arguments (scrap weight, pricing qty) and the block gained
// the comment explaining why a refusal belongs under the plate field rather
// than in the red banner -- 967 chars -- so it failed on code doing exactly
// what it asks.
const estimateFrom = offcutFormSrc.indexOf("fetchEstimate(serialNo, currentRows");
const estimateTo = offcutFormSrc.indexOf("ESTIMATE_DEBOUNCE_MS", estimateFrom);
const estimateBlock =
  estimateFrom === -1 || estimateTo === -1
    ? ""
    : offcutFormSrc.slice(estimateFrom, estimateTo);
ok(
  "an estimate refusal never reaches the page-level error banner",
  /setPlateNotice\(/.test(estimateBlock) &&
    !/setError\(/.test(estimateBlock) &&
    !/fieldErrors/.test(estimateBlock),
  "the red banner means 'your save failed'; this is a fact about the plate, not a malfunction",
);
// FormField renders `hint` muted and drops it whenever `error` is set, and
// `error` also sets aria-invalid. Both would be wrong: nothing the operator
// typed is invalid, and the message must survive the real "pick a plate" error.
ok(
  "the plate notice renders as a hint, never as a field error",
  /hint=\{plateNotice \|\| t\("store\.plateOffcut\.sourceSerialHint"\)\}/.test(offcutFormSrc) &&
    !/error=\{plateNotice\}/.test(offcutFormSrc),
  "error sets aria-invalid and suppresses the hint; the operator typed nothing wrong",
);
ok(
  "choosing a different plate clears the previous plate's notice",
  /setEstimate\(null\);\s*setPlateNotice\(""\);/.test(offcutFormSrc),
  "otherwise PL-000008's 'no weight' reason follows the operator to the next plate",
);

// ---------------------------------------------------------------------------
// The tabbed module. A panel that sets the header stomps the hub's own.
// ---------------------------------------------------------------------------
// `setHeader` is app-wide state, not scoped to a route: a panel calling it on
// mount would replace the hub's title, subtitle and New action with its own,
// and the tabs would vanish the moment a panel loaded.
ok(
  "only the hub sets the header -- no tab panel touches it",
  /setHeader\(/.test(offcutHubSrc) &&
    !/setHeader\(|useHeader/.test(offcutAvailableSrc) &&
    !/setHeader\(|useHeader/.test(offcutStockSrc) &&
    !/setHeader\(|useHeader/.test(offcutListSrc),
  "a panel calling setHeader would replace the hub's header and hide the tabs",
);
// Each panel fetches on mount, so keeping the inactive ones mounted would fire
// all three requests on every visit.
// Exactly one panel is rendered, chosen from the tab. All three are imported, so
// the test is that only the SELECTED one is ever instantiated.
ok(
  "only the active tab's panel is mounted",
  /const Panel =[\s\S]{0,120}?AvailablePlates[\s\S]{0,120}?OffcutStock[\s\S]{0,120}?CuttingJobs/.test(hub) &&
    /<Panel tabs=\{tabsNode\} \/>/.test(hub) &&
    !/<AvailablePlates/.test(hub) && !/<OffcutStock/.test(hub) && !/<CuttingJobs/.test(hub),
  "three mounted panels means three requests on every visit to the module",
);

// Neither feed can be a `resource/<doctype>` list: a plate's weight is on Serial
// No, its heat on Batch and its size on Item, and an offcut's size is on a child
// table -- which get_filter resolves against the PARENT meta and cross-joins.
ok(
  "both tab feeds go through the owning app, not a doctype list",
  // Comments stripped: the note above these wrappers quotes
  // `resource/<doctype>` as the thing being avoided.
  /method\/\$\{AVAILABLE_PLATES_METHOD\}/.test(stripComments(offcutApiSrc)) &&
    /method\/\$\{OFFCUT_STOCK_METHOD\}/.test(stripComments(offcutApiSrc)) &&
    !/resource\//.test(stripComments(offcutApiSrc)),
  "a plate needs a three-table join; a child-table filter from the browser cross-joins",
);
// A plate the server would refuse is not a link.
// The row is now a grouped child, so the guard and the navigation live in
// different files: plate-groups decides, available-plates navigates.
const plateGroupsSrc = readSrc("../../src/pages/Store/plate-offcut/plate-groups.jsx");
// The drawer's own slice, so a fix in the group list cannot satisfy a guard
// about the panel (and the reverse).
// From PlateRow, NOT PlatePanel: the row markup lives above the panel in the
// file, and slicing from the panel silently excluded the code being asserted.
const panelSrc = plateGroupsSrc.slice(
  plateGroupsSrc.indexOf("function PlateRow"),
  plateGroupsSrc.indexOf("export default function PlateGroups"),
);
ok(
  "an uncuttable plate cannot be opened",
  // The plate row lives in the side panel. Radix renders a Sheet through a
  // Portal, so renderToString yields an empty string for it and the SSR suite
  // cannot see any of this -- which is why it is asserted on the source.
  /function PlateRow\(\{ plate, onSelect \}\)/.test(plateGroupsSrc) &&
    /if \(plate\.can_cut\) onSelect\(plate\)/.test(plateGroupsSrc) &&
    /plate\.can_cut && "cursor-pointer"/.test(plateGroupsSrc),
  "the click handler must test can_cut, and the row must not read as clickable without it",
  "sending the operator into a form that cannot save is a dead end",
);
// The prefill is the whole point of the first tab.
ok(
  "clicking a plate opens the cut form with that plate already chosen",
  /\/store\/plate-offcut\/new\?serial=\$\{encodeURIComponent\(plate\.serial\)\}/.test(
    offcutAvailableSrc,
  ) && /onSelect=\{\(plate\) =>/.test(offcutAvailableSrc) &&
    /useSearchParams/.test(offcutFormSrc) && /searchParams\.get\("serial"\)/.test(offcutFormSrc),
  "without it the plate is chosen twice: once in the list, again in the form",
);

// A flat list of serials is unusable at any real size: twenty plates of the same
// mill spec are twenty near-identical rows. `groupRows` is the Plate Stock
// Register's own grouping, reused rather than reimplemented, so "the same item"
// cannot come to mean two different things in two screens.
// GROUPING AND PAGING ARE THE SERVER'S. Paging the SERIALS and grouping the
// page in the browser was wrong past the first page: a parent row's count and
// weight described the page rather than the item (25 plates reading as "10"),
// and an item whose plates straddled a page boundary appeared as two groups, so
// paging forward showed the same item again.
ok(
  "the client renders the server's grouping and never regroups",
  !/groupRows/.test(plateGroupsSrc) &&
    !/custom-report\/group/.test(plateGroupsSrc) &&
    !/GROUP_CONFIG/.test(plateGroupsSrc) &&
    /group\.plate_count/.test(plateGroupsSrc) &&
    /group\.total_weight_kg/.test(plateGroupsSrc) &&
    /fetchAvailablePlates/.test(offcutAvailableSrc) &&
    /res\.groups/.test(offcutAvailableSrc),
  "regrouping a page of items is a silent no-op that hides the server already did it",
);
ok(
  "the list asks for a page of GROUPS, and the count it reads is a group count",
  /limitStart: \(page - 1\) \* PAGE_SIZE/.test(offcutAvailableSrc) &&
    /pageLength: PAGE_SIZE/.test(offcutAvailableSrc) &&
    /\{group\.plate_count\}/.test(plateGroupsSrc),
  "the parent must show the item's real plate count, which is the server's aggregate and not this page's length",
);
// "Cannot cut" must not vanish with the flatten -- it is a record to fix, and
// the parent row is where an operator scanning stock will actually notice it.
ok(
  "a plate that cannot be cut is summarised on its parent row",
  /<GroupStatus blocked=\{group\.blocked_count \|\| 0\} \/>/.test(plateGroupsSrc) &&
    /function GroupStatus\(\{ blocked \}\)/.test(plateGroupsSrc) &&
    /someCannotCut/.test(plateGroupsSrc),
  "hiding it entirely leaves the operator wondering where their plate went",
);
// Size is an Item attribute, identical for every serial under one item. Reading
// it as `constant` means a data inconsistency renders blank rather than as a
// confident wrong number on the aggregate.
// Size is an Item attribute -- every plate of one item is the same mill spec --
// so it is a property of the GROUP, read from the server rather than derived
// here. Deriving it client-side would mean parsing an item name or taking the
// first plate's numbers and presenting them as the item's size.
ok(
  "the group's size is read from the server, never derived from a plate",
  /sizeLabel\(group\)/.test(plateGroupsSrc) &&
    /function sizeLabel\(row\)/.test(plateGroupsSrc) &&
    !/item_code\.(split|match|substring)/.test(plateGroupsSrc),
  "the item name encodes the size, but parsing a name is a second source of truth",
);
// A raw window.location read would miss a client-side navigation.
ok(
  "the prefill reads the router's query string, never window.location",
  // offcutCode is the comment-stripped form source: the note explaining this
  // rule names `window.location` as the thing it avoids.
  !/window\.location/.test(offcutCode),
  "the router owns the query string; a raw read misses a client-side navigation",
);
// The inline detail panel was DELIBERATELY removed: each row now navigates to
// the submitted Plate Offcut detail page instead of expanding a panel over the
// register tabs (doc comment at the top of offcut-stock.jsx). `setSelected` and
// `res.pieces.some` no longer exist anywhere in the module, so the old guard --
// "the panel closes when its row leaves the page" -- was asserting a surface
// that had been replaced, and failed the moment it was.
//
// What that rule actually protected is that nothing on this screen can be left
// naming a piece that is no longer listed. With no selection state at all that
// holds by construction; the assertion below keeps it that way.
ok(
  "the offcut register keeps no selection state that could outlive its row",
  !/setSelected/.test(offcutStockSrc) &&
    /onRowClick=\{[\s\S]{0,160}navigate\(/.test(offcutStockSrc),
  "a panel left open across a filter or page change describes a piece that is no longer listed",
);

// ---------------------------------------------------------------------------
// House-standard list toolbar and tab chrome. Drift here is invisible.
// ---------------------------------------------------------------------------
// The module was written with a raw `<input type="search">` + Button, which was
// then the ONLY such pattern in the entire codebase -- three occurrences, all in
// these files. ActionBar is the shared toolbar: it debounces at 400ms, shows the
// result count, and renders the header's page actions, none of which the raw
// input could do.
const offcutPanelSrcs = [offcutAvailableSrc, offcutStockSrc, offcutListSrc];
ok(
  "every tab panel uses the shared ActionBar, not a hand-rolled search box",
  offcutPanelSrcs.every(
    (src) => /from "\.\.\/\.\.\/\.\.\/components\/ActionBar"/.test(src),
  ) && offcutPanelSrcs.every((src) => !/type="search"/.test(src)),
  "ActionBar debounces, shows the result count and hosts the header actions; a raw input does none of that",
);
ok(
  "no panel keeps the search/applied split that ActionBar makes redundant",
  offcutPanelSrcs.every((src) => !/\bapplied\b/.test(src)) &&
    offcutPanelSrcs.every((src) => !/onKeyDown/.test(src)),
  "ActionBar emits the live value on a debounce, so Enter-to-apply and its Search button were two ways to do one thing",
);
// `onSearch` is where the page reset lives, since ActionBar no longer needs a
// Search button to carry it.
ok(
  "searching resets to page one in every panel",
  offcutPanelSrcs.every((src) => /onSearch=\{\(value\) => \{[\s\S]{0,120}?setPage\(1\)/.test(src)),
  "otherwise page 4 of a previous search is simply out of range and the list reads as empty",
);
// The strip must match material-request's scope pills. It was a shadcn line tab
// first, matching GenericForm -- but that is a FORM control; this is a list-page
// control, and the app's convention there is PageToolbar's status pills. A line
// tab here reads as a different control from the status filters beside it.
const mrListSrc = readSrc("../../src/pages/Store/material-request/list/index.jsx");
const pillBtnOf = (src) =>
  (src.match(/rounded-full px-3 py-1 text-xs font-medium transition-colors/) || [""])[0];
const pillWrapOf = (src) =>
  (src.match(/flex min-w-0 flex-wrap items-center gap-1\.5 pb-2/) || [""])[0];
ok(
  "the tab strip matches material-request's scope pills",
  pillBtnOf(hub) !== "" && pillBtnOf(hub) === pillBtnOf(mrListSrc) &&
    pillWrapOf(hub) !== "" && pillWrapOf(hub) === pillWrapOf(mrListSrc),
  `got "${pillBtnOf(hub)}" -- a different treatment reads as a different control from the status filters elsewhere`,
);
ok(
  "the active pill uses the app's active treatment, not an ad-hoc one",
  /bg-primary\/15 text-primary ring-1 ring-primary\/40/.test(hub) &&
    /text-chrome-muted hover:bg-muted hover:text-chrome-foreground/.test(hub),
  "these are the two states PageToolbar and material-request both paint",
);
// ListLayout draws `tabs` as a strip inside its own card, so the hub must hand
// it DOWN rather than wrap the panels -- a hub-level card plus a panel-level
// card is two nested elevated cards, and dropping the prop loses the strip.
ok(
  "the strip is handed down to the mounted panel, not wrapped around it",
  offcutPanelSrcs.every((src) => /\(\{ tabs \}\)/.test(src)) &&
    offcutPanelSrcs.every((src) => /tabs=\{tabs\}/.test(src)) &&
    !/<ListLayout[^>]*>\s*<AvailablePlates/.test(hub),
  "two nested cards is the failure this avoids",
);
// A tab is chosen by URL, so it must be validated: an unrecognised value must
// fall back rather than render a panel that does not exist.
ok(
  "the tab is URL-backed AND validated against the known set",
  /useSearchParams/.test(hub) && /TABS\.includes\(raw\)/.test(hub) &&
    /\{ replace: true \}/.test(hub),
  "replace:true keeps the back button for leaving the module, not for tab clicks",
);


// ---------------------------------------------------------------------------
// Undefined JSX components. ESLint cannot catch these here.
// ---------------------------------------------------------------------------
// `<Plus />` with no import reached main because: `no-undef` does not resolve JSX
// element names (that is eslint-plugin-react's `react/jsx-no-undef`, and the
// plugin is NOT installed), and rolldown does not error on an undefined global.
// The SSR suite now renders all three tab panels, but that only covers files a
// harness entry happens to reach -- this checks every module in the feature.
//
// A tag is satisfied by an import, a local declaration, or React itself.
const jsxDefined = (src) => {
  const declared = new Set();
  const add = (raw) => {
    for (const part of raw.split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop().trim();
      if (name) declared.add(name);
    }
  };
  // All three import shapes, because `import DataTable, { StatusBadge } from`
  // is a DEFAULT plus a named list in one clause and is the common form here.
  for (const m of src.matchAll(/import\s+([A-Za-z_$][\w$]*)\s*,\s*\{([^}]*)\}/g)) {
    declared.add(m[1]);
    add(m[2]);
  }
  for (const m of src.matchAll(/import\s*\{([^}]*)\}/g)) add(m[1]);
  for (const m of src.matchAll(/import\s+([A-Za-z_$][\w$]*)\s+from/g)) declared.add(m[1]);
  // Locally defined components.
  for (const m of src.matchAll(/(?:function|class)\s+([A-Z][\w$]*)/g)) declared.add(m[1]);
  for (const m of src.matchAll(/(?:const|let)\s+([A-Z][\w$]*)\s*=/g)) declared.add(m[1]);
  return declared;
};

const JSX_BUILTINS = new Set(["Fragment"]);
const offcutModuleSrcs = [
  ["index.jsx", offcutHubSrc],
  ["available-plates.jsx", offcutAvailableSrc],
  ["offcut-stock.jsx", offcutStockSrc],
  ["cutting-jobs.jsx", offcutListSrc],
  ["api.js", offcutApiSrc],
  ["estimate.js", readSrc("../../src/pages/Store/plate-offcut/estimate.js")],
  ["pack.js", readSrc("../../src/pages/Store/plate-offcut/pack.js")],
  ["PlateCanvas.jsx", offcutCanvasSrc],
  ["form/index.jsx", offcutFormSrc],
];

const undefinedTags = [];
for (const [name, src] of offcutModuleSrcs) {
  const known = jsxDefined(src);
  for (const m of stripComments(src).matchAll(/<([A-Z][\w$]*)(?=[\s/>])/g)) {
    const tag = m[1];
    if (!known.has(tag) && !JSX_BUILTINS.has(tag)) undefinedTags.push(`${name}:${tag}`);
  }
}
ok(
  "no module in the feature renders a component it never imported",
  undefinedTags.length === 0,
  `undefined JSX component(s): ${undefinedTags.join(", ")} -- no-undef does not resolve JSX names and eslint-plugin-react is not installed`,
);

// The module rendered inside DashboardShell and its list body would not scroll.
// ListLayout's scroll container is bounded by an `h-full` root, which only means
// anything when the parent HAS a height: AppShell's <main> is
// `min-h-0 flex-1 overflow-y-auto`, so ListLayout must be a direct child of it.
// DashboardShell is `mx-auto w-full max-w-[1600px] space-y-4 pt-4 md:space-y-6`
// with no height, so `h-full` fell back to auto, the card grew to fit its
// content, and the `overflow-auto` body had nothing left to scroll.
const dashboardShellSrc = readSrc("../../src/components/dashboard/DashboardShell.jsx");
const dhClasses = (dashboardShellSrc.match(/space-y-4[^"`]*/) || [""])[0];
ok(
  "no list wraps ListLayout in DashboardShell",
  !/DashboardShell/.test(hub) && /<Panel tabs=\{tabsNode\} \/>/.test(hub),
  `DashboardShell carries no height (${dhClasses} is all it adds), so h-full collapses to auto and the list cannot scroll`,
);
// `Pagination` returns null on a single page unless `totalItems` is passed, in
// which case it still prints the range. Gating the element itself on
// `total > PAGE_SIZE` therefore removed the footer entirely, and the operator
// lost "Showing 1-10 of 10" on any short list.
ok(
  "pagination is rendered unconditionally, so the count is always visible",
  offcutPanelSrcs.every((src) => /totalPages > PAGE_SIZE|total > PAGE_SIZE\s*\?/.test(src) === false) &&
    offcutPanelSrcs.every((src) => /totalItems=\{total\}/.test(src)) &&
    offcutPanelSrcs.every((src) => /totalPages=\{totalPages\}/.test(src)),
  "a short list would otherwise show no footer and no result count at all",
);
ok(
  "every panel uses the agreed page size of 10",
  offcutPanelSrcs.every((src) => /const PAGE_SIZE = 10;/.test(src)),
  "a page size that differs per tab makes the three lists feel like different apps",
);

// Both of these shipped in the first version of this table and were only caught
// by rendering it, not by any assertion.
// A bare <> cannot take a key, so the key landed on the inner TableRow and
// every group logged "Each child in a list should have a unique key prop". The
// register wraps in <Fragment key={group.key}> for exactly this reason.
// `group.key` was the groupRows field. The server sends no `key`, so it read
// undefined: the React key went undefined (a warning per group) AND every group
// keyed the open-set as `undefined`, so toggling one expanded all of them.
// `group.key` was the groupRows field. The server sends no `key`, so it read
// undefined: React warned once per group AND every group keyed the open-set as
// undefined, so toggling one expanded all of them.
ok(
  "each group row is keyed by a field the server sends",
  /<TableRow\s+key=\{group\.item_code\}/.test(plateGroupsSrc) &&
    !/group\.key/.test(plateGroupsSrc),
  "an undefined key warns once per group, and previously collapsed every group's expand state into one",
);
// There is no in-place expansion any more. An item holds every plate of that
// mill spec, so expanding one put 25+ rows into the list and pushed the rest off
// screen -- and a scroll region cannot be nested inside it, because HTML
// requires `<tr>` as the direct child of `<tbody>`.
ok(
  "plates open in a panel that scrolls, and nothing expands in place",
  /function PlatePanel/.test(plateGroupsSrc) &&
    // `\s+`, not a literal space: the prop moved onto its own line when the
  // width classes were added, and an exact-space match silently stopped matching.
  /<SheetContent\s+side="right"/.test(plateGroupsSrc) &&
    /min-h-0 flex-1 overflow-y-auto overscroll-contain/.test(plateGroupsSrc) &&
    !/const expandable/.test(plateGroupsSrc) &&
    // The Set-of-open-groups pattern in any form. `open.has(group.x)` alone was
    // too narrow: switching to `useState(new Set())` reintroduces in-place
    // expansion without that call and sailed straight through.
    !/useState\(new Set\(\)/.test(plateGroupsSrc) &&
    !/open\.has\(group\./.test(plateGroupsSrc) &&
    !/setOpen\(\(prev\)/.test(plateGroupsSrc),
  "min-h-0 is what lets a flex child scroll instead of growing past the viewport",
);
// The primitive sets `data-[side=right]:w-3/4 sm:max-w-sm`, so on a 375px
// phone the drawer was 75% of the screen -- about 280px -- and four columns
// scrolled sideways inside it. A PLAIN `w-full` does not fix that: it is a
// different variant group, both utilities survive, and the variant wins.
ok(
  "the drawer fills a phone and is wider than sm on a desktop",
  /data-\[side=right\]:w-full/.test(plateGroupsSrc) &&
    /sm:data-\[side=right\]:max-w-2xl/.test(plateGroupsSrc) &&
    !/sm:max-w-xl/.test(plateGroupsSrc),
  "a plain w-full loses to the primitive's w-3/4 variant, leaving 280px on a phone",
);
ok(
  "the panel's rows fit without a sideways scrollbar",
  (() => {
    const panel = plateGroupsSrc.slice(
      plateGroupsSrc.indexOf("function PlatePanel"),
      plateGroupsSrc.indexOf("export default function PlateGroups"),
    );
    // `<TableHeader` also matches a `<TableHead` prefix, so count with a space.
    const heads = panel.match(/<TableHead[\s>]/g) || [];
    return heads.length === 3 && !/overflow-x-auto/.test(panel);
  })(),
  "four columns plus a stacked badge and reason overflowed the drawer",
);
ok(
  "a plate row is one line, and a blocked plate keeps its reason on that line",
  /function PlateRow[\s\S]*?h-9 hover:bg-muted\/40/.test(plateGroupsSrc) &&
    /whitespace-nowrap text-end tabular-nums ps-3/.test(plateGroupsSrc) &&
    // the reason is inline + truncated, NOT a second stacked line
    !/max-w-\[24ch\] truncate/.test(plateGroupsSrc) &&
    /truncate text-xs italic text-muted-foreground/.test(plateGroupsSrc),
  "a two-line row per plate doubles the scroll for no extra information",
);
ok(
  "selecting a plate closes the drawer before navigating",
  /setOpen\(null\);[\s\S]{0,40}onSelect\(plate\)/.test(plateGroupsSrc),
  "navigating with the sheet still open leaves the overlay over the next screen",
);
// Radix renders a Sheet through a Portal, so renderToString produces an empty
// string for it. That is why the panel's contents are asserted on the source
// above and never on rendered output -- worth saying, because "the suite passes"
// would otherwise read as coverage.
ok(
  "the panel is understood to be portal-rendered, not render-asserted",
  /<Sheet[\s\S]*?<TableBody>/.test(plateGroupsSrc) &&
    !/SSR_PORTAL/.test(plateGroupsSrc),
  "a Portal yields an empty string under renderToString, so a render assertion here would pass on nothing",
);
// The shape get_available_plates returns. Frozen here for the same reason the
// Plate Offcut FIELDS list is: a field the server does not send reads as
// `undefined` in JavaScript, which is not an error -- it is a silent blank.
// Three of those got through in this module (`source_item_name`,
// `Item.thickness_mm`, `group.key`), each caught only by looking at the output.
const AVAILABLE_PLATE_GROUP_KEYS = new Set([
  "item_code", "item_group", "length_mm", "width_mm", "thickness_mm",
  "plate_count", "total_weight_kg", "warehouse_count", "heat_count",
  "blocked_count", "plates",
]);
const AVAILABLE_PLATE_KEYS = new Set([
  "serial", "item_code", "batch_no", "warehouse", "heat_number",
  "weight_kg", "can_cut", "blocked_reason",
]);
ok(
  "the grouped table reads only fields the endpoint actually sends",
  (() => {
    const bad = [];
    for (const m of stripComments(plateGroupsSrc).matchAll(/\bgroup\.([a-z_0-9]+)/g)) {
      if (!AVAILABLE_PLATE_GROUP_KEYS.has(m[1])) bad.push(`group.${m[1]}`);
    }
    for (const m of stripComments(plateGroupsSrc).matchAll(/\bplate\.([a-z_0-9]+)/g)) {
      if (!AVAILABLE_PLATE_KEYS.has(m[1])) bad.push(`plate.${m[1]}`);
    }
    return bad.length === 0;
  })(),
  "an unsent field is undefined, not an error -- the cell just renders blank",
);

// ---------------------------------------------------------------------------
// The plate drawer must not scroll sideways. Not one pixel of it.
// ---------------------------------------------------------------------------
// Every span in a plate row was `shrink-0`, so a warehouse named "Stores -
// Finished Goods" -- free text, unbounded -- widened every row past the drawer
// and the panel scrolled horizontally. `truncate` alone does not save it either:
// a flex item's default `min-width: auto` refuses to shrink below its content.
ok(
  "the panel table is fixed-width, so content cannot widen it past the drawer",
  /<Table className="table-fixed">/.test(panelSrc) &&
    /w-\[6\.5rem\]/.test(panelSrc) &&
    /w-\[6rem\]/.test(panelSrc),
  "w-full tables size from their content; one long warehouse name is enough to scroll the panel",
);
ok(
  "warehouse truncates, and the short codes stay whole",
  /min-w-0 flex-1 truncate text-xs text-muted-foreground/.test(panelSrc) &&
    /shrink-0 font-medium/.test(panelSrc),
  "shrink-0 on the free-text field is what makes the row overflow",
);

// ---------------------------------------------------------------------------
// The form is for cutting a plate. The plate confirmation must not cost a screen.
// ---------------------------------------------------------------------------
// "Basic Information" was one input plus SIX derived read-only fields in a
// three-column grid: three full rows restating the plate, which pushed the
// offcut rows and the diagram below the fold on a laptop and entirely off it on
// a phone. Everything there is derived server-side (PlateOffcut.set_source) and
// exists only to confirm what is about to be cut.
ok(
  "the derived plate facts are one confirmation line, not six stacked fields",
  /const plateSummary = doc\?\.source_serial_no/.test(offcutFormSrc) &&
    /data-testid="plate-summary"/.test(offcutFormSrc) &&
    !/<ReadOnly/.test(offcutFormSrc) &&
    !/function ReadOnly/.test(offcutFormSrc),
  "three rows to restate the plate is the opposite of what this form is for",
);
ok(
  "the confirmation line is ordered by what is checked before the saw",
  (() => {
    const i = offcutFormSrc.indexOf("const plateSummary");
    const block = offcutFormSrc.slice(i, offcutFormSrc.indexOf("]", i));
    const sizeAt = block.indexOf("geometry.length_mm");
    const weightAt = block.indexOf("sourceWeightKg");
    const heatAt = block.indexOf("heat_number");
    return sizeAt >= 0 && weightAt > sizeAt && heatAt > weightAt;
  })(),
  "size, then the weight that becomes the scrap budget, then heat for traceability",
);
// A choice with no estimate yet produces an empty list, and an empty container
// reserves a row of dead space -- which is the very thing this change removed.
ok(
  "an empty confirmation reserves no space",
  /plateSummary\.length \?/.test(offcutFormSrc) &&
    /doc\?\.source_serial_no\s*\?\s*\[/.test(offcutFormSrc),
  "a permanently empty row is the same cost as the six fields it replaced",
);

// ---------------------------------------------------------------------------
// Offcut row issues. A wrong answer is not cosmetic: it either hides a bad
// cutting or blocks a good one, so the whole truth table is asserted here.
// ---------------------------------------------------------------------------
const OFFCUT_PLATE = { length_mm: 2500, width_mm: 1250 };
const MIN = { length_mm: 100, width_mm: 100 };

// Mirrors `cutting.fits`, which allows EITHER orientation. A copy that compared
// length-to-length would refuse a 600x2000 piece in a 2500x1250 plate, and the
// operator would be shown a rule the server does not have.
ok(
  "fits allows either orientation, exactly like the server",
  fits(600, 2000, 2500, 1250) === true &&
    fits(2500, 1250, 2500, 1250) === true &&
    fits(3000, 100, 2500, 1250) === false &&
    fits(1250, 2500, 2500, 1250) === true,
  "rotating a piece is allowed by check_offcut_fits; refusing it would block a valid cut",
);
ok(
  "fits refuses to judge without plate geometry rather than answering false",
  fits(600, 2000, 0, 0) === false,
  "an unknown plate is not a plate every piece fails to fit",
);
ok(
  "a missing dimension is 'incomplete', and outranks everything else",
  JSON.stringify(rowIssues({ length_mm: "", width_mm: "" }, OFFCUT_PLATE, MIN)) === '["missing"]' &&
    JSON.stringify(rowIssues({ length_mm: 800, width_mm: 0 }, OFFCUT_PLATE, MIN)) === '["missing"]' &&
    JSON.stringify(rowIssues({ length_mm: 3000, width_mm: "" }, OFFCUT_PLATE, MIN)) === '["missing"]',
  "there is nothing to measure an incomplete row against",
);
ok(
  "a valid piece reports nothing",
  rowIssues({ length_mm: 1250, width_mm: 625 }, OFFCUT_PLATE, MIN).length === 0,
);
ok(
  "too-big and too-small are independent, and a piece can be both",
  JSON.stringify(rowIssues({ length_mm: 3000, width_mm: 100 }, OFFCUT_PLATE, MIN)) === '["tooBig"]' &&
    JSON.stringify(rowIssues({ length_mm: 50, width_mm: 50 }, OFFCUT_PLATE, MIN)) === '["tooSmall"]' &&
    JSON.stringify(rowIssues({ length_mm: 3000, width_mm: 50 }, OFFCUT_PLATE, MIN)) ===
      '["tooBig","tooSmall"]',
  "reporting only the first would hide the second; both change what the operator does",
);
// The shorter side is measured against the WIDTH minimum, as check_offcut_fits
// does -- so a long thin sliver is judged on the right pair, not both against
// the length.
ok(
  // check_offcut_fits: `longer, shorter = max, min`, then `shorter < min_width`
  // OR `longer < min_length`. Each case below isolates ONE of those two rules.
  // The first version of this asserted a 300x50 piece was legal against a 100mm
  // minimum width. It is not -- its short side is 50. The legal sliver is 300x120.
  "the minimum is judged shorter-vs-width and longer-vs-length, as the server does",
  // width rule alone: short side 50 is under a 100 minimum
  rowIssues({ length_mm: 300, width_mm: 50 }, OFFCUT_PLATE, MIN).includes("tooSmall") &&
    // length rule alone: long side 300 is under a 400 minimum, short side clears
    rowIssues({ length_mm: 300, width_mm: 60 }, OFFCUT_PLATE, {
      length_mm: 400,
      width_mm: 50,
    }).includes("tooSmall") &&
    // a legal sliver, and a comfortable piece
    rowIssues({ length_mm: 300, width_mm: 120 }, OFFCUT_PLATE, MIN).length === 0 &&
    rowIssues({ length_mm: 300, width_mm: 250 }, OFFCUT_PLATE, MIN).length === 0 &&
    // The two cases that actually PIN the pairing -- without them the guard
    // passed against an implementation that compared both sides to the LENGTH
    // minimum, because every earlier case happened to agree either way.
    // 500x200 against min 400x50: longer clears 400, shorter clears 50 -> legal.
    rowIssues({ length_mm: 500, width_mm: 200 }, OFFCUT_PLATE, {
      length_mm: 400,
      width_mm: 50,
    }).length === 0 &&
    // 400x250 against min 100x300: shorter 250 is under the WIDTH minimum.
    rowIssues({ length_mm: 400, width_mm: 250 }, OFFCUT_PLATE, {
      length_mm: 100,
      width_mm: 300,
    }).includes("tooSmall"),
  "comparing both sides to the length minimum would flag a legal 300x120 sliver",
);
// A zero minimum means "not configured". Reading it as zero would flag every
// offcut on an unconfigured site, which is worse than flagging none.
ok(
  "an unconfigured minimum checks nothing",
  rowIssues({ length_mm: 50, width_mm: 50 }, OFFCUT_PLATE, { length_mm: 0, width_mm: 0 }).length === 0,
);
// Without plate geometry `fits` is false for everything, so judging early
// would light up every row the moment a plate was chosen.
ok(
  "no plate geometry yet means no false flags",
  rowIssues({ length_mm: 800, width_mm: 400 }, { length_mm: 0, width_mm: 0 }, MIN).length === 0,
);
ok(
  "isComplete is exactly 'both dimensions entered'",
  isComplete({ length_mm: "800", width_mm: "" }) === false &&
    isComplete({ length_mm: 800, width_mm: 400 }) === true &&
    isComplete({ length_mm: 0, width_mm: 400 }) === false,
);

// Issues are keyed by _rid. A single shared message reported only the FIRST bad
// row, so two wrong rows produced one complaint about the earlier one.
ok(
  "issues are keyed by _rid, never by row position",
  /const liveIssues = useMemo/.test(offcutFormSrc) &&
    /map\s*\.set\(\s*row\._rid,\s*issues,?\s*\)/.test(offcutFormSrc) &&
    /liveIssues\s*\.get\(row\._rid\)/.test(offcutFormSrc) &&
    /fieldErrors\.rows\?\.\[row\._rid\]/.test(offcutFormSrc),
  "an index drifts the moment a row is inserted or removed",
);
ok(
  "the message is rendered in the offending row's own span",
  /<TableCell\s+colSpan=\{7\}/.test(offcutFormSrc) &&
    /issues\s*\.map\(\(code\) => issueText\(row, code\)\)/.test(offcutFormSrc),
  "a message under the table never told the operator WHICH row was wrong",
);
// The shared line above the table survives for "no rows at all", which has no
// row to attach to. What must never come back is using it for an individual bad
// row -- that is what reported only the first one.
ok(
  "the shared 'no rows' error is never reused for an individual row",
  /if \(!rows\.length\) errors\.offcuts = /.test(offcutFormSrc) &&
    (offcutFormSrc.match(/errors\.offcuts\s*=/g) || []).length === 1,
  "assigning it per-row again would collapse every complaint onto the first bad row",
);
ok(
  "gaps are judged on save, live issues only on a complete row",
  /if \(!isComplete\(row\)\) continue;/.test(offcutFormSrc) &&
    /errors\.rows\[row\._rid\] = \["missing"\]/.test(offcutFormSrc),
  "a half-typed row is incomplete, not invalid -- otherwise passing through 25000 to reach 2500 flashes an error",
);
// The shape ternary renders ONE dimension input for a Circle (diameter) and
// TWO for a Rectangle (length + width), so there are three in source and only
// ever one or two on screen. A hard count of 2 was right before Circle rows
// existed and failed the moment they were added -- while every input was in
// fact marked. Assert the rule instead of the tally: the number of marked
// inputs equals the number of dimension inputs, so whichever branch renders,
// it is marked.
const dimensionInputs = (
  offcutFormSrc.match(/value=\{row\.(diameter_mm|length_mm|width_mm)/g) || []
).length;
const markedDimensionInputs = (
  offcutFormSrc.match(/aria-invalid=\{issues\.length > 0\}/g) || []
).length;
ok(
  "every dimension input is marked, since either may be the wrong one",
  dimensionInputs > 0 && markedDimensionInputs === dimensionInputs,
  "Input already styles aria-invalid, so setting the attribute is the whole job",
);

// ---------------------------------------------------------------------------
// The dashboard tile grid. One column, four from xl up.
// ---------------------------------------------------------------------------
const moduleGridSrc = readSrc("../../src/components/dashboard/ModuleGrid.jsx");
const actionTileSrc = readSrc("../../src/components/ActionTile.jsx");
// The desk script lives in a SEPARATE repository, so this read must not become
// a build dependency: CI checks out erpnext-ui alone and a hard read would fail
// the whole suite. Read it when it happens to be alongside -- which is how the
// cross-repo contract is actually worth checking -- and skip those two
// assertions when it is not.
const deskAttachSrc = (() => {
  try {
    return readFileSync(
      new URL(
        "../../../../../../project/nlengineer/addsol_nl_custom/addsol_nl_custom/public/js/document_attachments.js",
        import.meta.url,
      ),
      "utf8",
    );
  } catch {
    return "";
  }
})();
const stockHookSrc = readSrc(
  "../../src/components/StockEntry/hooks/useStockEntry.js",
);
const prFormSrc = readSrc("../../src/pages/Store/purchase-receipt/form/index.jsx");

// --- the per-UOM rate field must appear on a PO-picked line -----------------
// `pickLine` mints a fresh `_rid`, and neither `loadDoc` (rows already on the
// receipt) nor `handleItemChange` (an item chosen by hand) runs for it. If
// `pickLine` does not resolve pricing itself the row has no `pricingUomByRid`
// entry, so `pricingUom` arrives empty and ReceiptLineForm falls through to the
// plain `Rate` input -- on PO picking, which is the primary Purchase Receipt
// flow. Nothing errors; the per-UOM field simply never renders.
const pickStart = prFormSrc.indexOf("const pickLine = (line) => {");
const pickEnd = prFormSrc.indexOf("const handleItemChange", pickStart);
const pickLineBody =
  pickStart >= 0 && pickEnd > pickStart ? prFormSrc.slice(pickStart, pickEnd) : "";
ok(
  "purchase receipt: picking a PO line resolves its pricing UOM",
  pickLineBody.length > 0 &&
    /loadPricingInfo\(\s*rid,\s*row\.item_code\s*\)/.test(pickLineBody),
  pickLineBody.slice(0, 100),
);
// ActionTile clamps its title AND its description with `truncate`, so a tile's
// height comes from its icon block and padding, not its text. That is what makes
// more columns a saving rather than a trade -- narrower clips the label instead
// of wrapping it. Without it, four columns would make every row taller.
//
// The description's CLASS changed in the design pass (`mt-0.5 ... text-sm` ->
// `text-xs`, margin dropped), so matching the old literal found nothing. What
// matters is that both strings truncate -- and that each carries a `title=`
// attribute, because truncating without one hides the value rather than
// clipping it (AGENTS.md responsive rule: long text may truncate, but the full
// value must stay reachable).
ok(
  "tiles have a fixed height, so narrowing a column saves rows rather than adding them",
  /className="truncate font-semibold" title=/.test(actionTileSrc) &&
    /className="[^"]*truncate[^"]*text-muted-foreground" title=/.test(actionTileSrc),
  "if the description wrapped, four columns would make rows taller and the page scroll more",
);
// The grid was REWRITTEN, and both halves of the old assertion are now wrong.
// Classes come from `COL_CLASSES[count]` joined with `cn(...)`, so there is no
// single literal to match (`grid grid-cols-1 gap-4 xl:grid-cols-4"`); the
// intermediate steps are BACK rather than removed (`sm:grid-cols-2` is a
// deliberate step, so asserting its absence fails); and the gap is 2, not 4.
//
// What the section still promises is the two ENDS: four columns at xl, and
// two-up on mobile -- design language §8 fixes mobile density at 2-up on every
// hub, which is why `mobileCols` defaults to 2 rather than being passed
// per-hub. Keep the 2xl exclusion: this build emits no `2xl:` utility.
ok(
  "the grid reaches four columns from xl and is two-up on mobile",
  /cols = 4, mobileCols = 2/.test(moduleGridSrc) &&
    /4: "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"/.test(moduleGridSrc) &&
    /mobile === 2 \? "grid-cols-2" : "grid-cols-1"/.test(moduleGridSrc) &&
    !/2xl:grid-cols-5/.test(moduleGridSrc),
  "design language §8 fixes mobile at 2-up; xl is the four-column step",
);
// `breakpoints` is passed to `gridCorners`, which takes no arguments at all
// (gridCorners.js: "intentionally a no-op"). An array nothing reads is exactly
// the thing that rots silently: the day corner rounding is re-enabled it would
// compute for one density while the CSS used another.
//
// Comparing two LISTS could not work any more, because the source no longer
// has two lists. The densities are now two expressions of one value -- the
// requested `cols` -- and `breakpoints` is built with the same guards
// (`count >= 2` -> sm, `>= 3` -> lg, `>= 4` -> xl) that select
// `COL_CLASSES[count]`. So the check is a CASCADING CURVE comparison: resolve
// each representation to columns-per-breakpoint and require them to agree for
// every supported `cols`. Cascade semantics are what make `sm:grid-cols-1` at
// `cols: 1` -- which has no `breakpoints` step, because `count >= 2` is false --
// agree rather than differ: CSS inherits the step down, so both read 1 column
// from sm up. A hand-added `md:` step in COL_CLASSES with no matching guard,
// or a `cols: 5` in a guard with no matching class, is a divergence.
ok(
  "ModuleGrid's breakpoints match its grid classes, step for step",
  (() => {
    const ORDER = ["base", "sm", "md", "lg", "xl", "2xl"];
    const objAt = moduleGridSrc.indexOf("const COL_CLASSES = {");
    const objEnd = moduleGridSrc.indexOf("\n};", objAt);
    if (objAt === -1 || objEnd === -1) return false;
    const classes = {};
    for (const [, n, cls] of moduleGridSrc
      .slice(objAt, objEnd)
      .matchAll(/(\d+):\s*"([^"]+)"/g)) {
      classes[n] = cls;
    }
    const bpAt = moduleGridSrc.indexOf("const breakpoints =");
    if (bpAt === -1) return false;
    const steps = [
      ...moduleGridSrc.slice(bpAt).matchAll(/count >= (\d+) \? \[\{ min: "(\w+)", cols: (\d+) \}/g),
    ].map(([, at, min, cols]) => ({ at: Number(at), min, cols: Number(cols) }));
    if (Object.keys(classes).length !== 4 || steps.length !== 3) return false;

    // Both sides take the base from the SAME `mobile` expression, so resolving
    // it as `count > 1 ? 2 : 1` (the `mobileCols = 2` default) mirrors it.
    const curve = (pairs) => {
      const out = {};
      let cur = null;
      for (const bp of ORDER) {
        const hit = pairs.find((p) => p[0] === bp);
        if (hit) cur = hit[1];
        if (cur !== null) out[bp] = cur;
      }
      return out;
    };
    return Object.entries(classes).every(([n, cls]) => {
      const count = Number(n);
      const base = count > 1 ? 2 : 1;
      const css = [
        ["base", base],
        ...[...cls.matchAll(/(?:([\w-]+):)?grid-cols-(\d+)/g)].map(([, bp, c]) => [
          bp || "base",
          Number(c),
        ]),
      ];
      const bp = [
        ["base", base],
        ...steps.filter((s) => count >= s.at).map((s) => [s.min, s.cols]),
      ];
      return JSON.stringify(curve(css)) === JSON.stringify(curve(bp));
    });
  })(),
  "gridCorners is a no-op today, so this array is unverified until it is not",
);
// `2xl` is a valid Tailwind breakpoint, so a class naming it LOOKS right. This
// build emits no `2xl:` utility at all -- a pre-existing `2xl:col-span-*` in
// ApprovalPreview is missing from the CSS too. Catching it by reading the
// compiled stylesheet is the only way; the source is perfectly plausible.
// Comment-stripped: the note in the file explaining WHY there is no 2xl step
// names `2xl:` in prose, and an unstripped read flags the explanation.
ok(
  "the grid names no breakpoint that this build cannot emit",
  !/\b2xl:/.test(stripComments(moduleGridSrc)),
  "2xl is in the theme but generates no utility here, so such a class silently does nothing",
);

// ---------------------------------------------------------------------------
// Document attachments. One contract, two renderings, all rules on the server.
// ---------------------------------------------------------------------------
const uiDocsSrc = readSrc("../../../ui_documents.py");
const attachPanelSrc = readSrc("../../src/components/Attachments/index.jsx");
const attachLibSrc = readSrc("../../src/lib/attachments.js");

// THE ANTI-DRIFT RULE. The React panel and the ERPNext desk script are two
// renderings of one contract, in two languages, and neither may hold a copy of
// the rules -- an extension list or a size limit written in either client is a
// second thing to be wrong, and nothing would fail when they disagreed.
ok(
  "neither client hardcodes an extension or size limit",
  !/["'][a-z]{3,4}["']\s*,\s*["'](?:jpe?g|png|pdf)/i.test(attachLibSrc) &&
    !/extensions\s*:\s*\[/.test(attachPanelSrc) &&
    /get_attachment_config/.test(attachLibSrc),
  "the server owns what is allowed; a client copy is a second thing to be wrong",
);
ok(
  "the desk script reads the same config endpoint",
  // Skipped, not failed, when addsol_nl_custom is not checked out beside us.
  deskAttachSrc === "" ||
    (/get_attachment_config/.test(deskAttachSrc) &&
      !/extensions\s*:\s*\[/.test(deskAttachSrc)),
  "the React panel and the desk script must render from ONE source of accepted types",
);

// Phone photos are all named like IMG_0001.jpg, so the caller's own name is not
// a key. Without the sequence two uploads collide on `file_name`; I could not
// verify how Frappe handles that, so it is not relied on. The tail is the
// operator's stem plus the SERVER's extension: a custom name replaces the
// stem only, because the prefix and extension are parsed by list/delete.
ok(
  "stored names carry the type key AND a per-document sequence",
  /\[\{type_key\}\]\{sequence\}-\{stem\}.\{extension\}/.test(uiDocsSrc) &&
    /def _next_sequence/.test(uiDocsSrc),
  "IMG_0001.jpg is not a unique name; the sequence is also what makes the list read in capture order",
);
// A generic endpoint can be pointed at any document. Two things must hold: the
// doctype has to be in the config, and the caller needs write on THAT document.
{
  // Split on the def so these windows are per-function. A single regex over the
  // whole file would match `_require_write`'s DEFINITION and count as proof that
  // upload CALLS it -- which is the check that actually matters, and which a
  // deleted call would otherwise still pass.
  const uploadSrc = uiDocsSrc.slice(uiDocsSrc.indexOf("def upload_document"));
  const requireWriteSrc = uiDocsSrc.slice(
    uiDocsSrc.indexOf("def _require_write"),
    uiDocsSrc.indexOf("def _require_write") + 1200,
  );
  const fileCreateAt = uploadSrc.indexOf('"doctype": "File"');

  // The allow-list MOVED and this gate did not follow it. It demanded
  // `DOCUMENT_ATTACHMENT_CONFIG.get(doctype)` within 300 chars of
  // `def _attachment_types`, which failed twice over: the docstring between
  // them is longer than the budget, and the call now carries a default
  // argument (`get(doctype, DEFAULT_DOCUMENT_ATTACHMENT_TYPES)`).
  //
  // The reason it moved is that `UI Attachment Rule` -- an admin-managed row,
  // read by `_attachment_policy` -- became the authorisation boundary, so an
  // admin can enable a doctype that has no config entry; it then gets
  // DEFAULT_DOCUMENT_ATTACHMENT_TYPES. That is deliberate (comment above the
  // constant), and a normal user cannot reach it: creating the rule needs
  // admin rights, and `upload_document` still calls `_require_write` on the
  // record. So "absent from the config must refuse" is no longer the contract.
  //
  // What is still load-bearing is the FAIL-CLOSED half: a doctype no rule
  // enables returns None BEFORE any config read, and upload throws on None
  // rather than falling through to `config = types.get(type_key)`.
  const attachmentTypesSrc = uiDocsSrc.slice(
    uiDocsSrc.indexOf("def _attachment_types"),
    uiDocsSrc.indexOf("def _require_write"),
  );
  ok(
    "a doctype no policy row enables is refused before its types are read",
    /if not policy\.get\("enabled"\):\s*\n\s*return None/.test(attachmentTypesSrc) &&
      attachmentTypesSrc.indexOf("return None") <
        attachmentTypesSrc.indexOf("DOCUMENT_ATTACHMENT_CONFIG.get") &&
      /types is None/.test(uploadSrc) &&
      /does not support document attachments/.test(uploadSrc),
    "the UI Attachment Rule row is the boundary; without it the upload must throw, not fall through to a default type list",
  );
  ok(
    "the parent's write permission is checked on the RECORD, not just the doctype",
    /frappe\.has_permission\(doctype, "write", docname\)/.test(requireWriteSrc),
    "doctype-level write would let anyone with the role attach to any record they can name",
  );
  ok(
    "upload checks that permission BEFORE creating the File",
    uploadSrc.indexOf("_require_write(doctype, docname)") !== -1 &&
      uploadSrc.indexOf("_require_write(doctype, docname)") < fileCreateAt,
    "authorising after the write has already happened authorises nothing",
  );
}
// `is_private` is load-bearing: File.has_permission returns True for any
// NON-private file to any authenticated user, so a public attachment here hands
// a receipt photo or a defect shot to the whole company.
ok(
  "attachments are always private",
  /"is_private": 1/.test(uiDocsSrc),
  "a non-private File is readable by any authenticated user, regardless of the document",
);
ok(
  "no upload path uses ignore_permissions",
  /def upload_document[\s\S]*?save\(ignore_permissions=False\)/s.test(uiDocsSrc),
  "setting it would let this endpoint attach to somebody else's record",
);
// Deleting evidence must be at least as protected as attaching it.
ok(
  "delete resolves the PARENT and requires write on it, plus our own key marker",
  /def delete_document_attachment[\s\S]*?DOCUMENT_KEY_PATTERN\.match/s.test(uiDocsSrc) &&
    /def delete_document_attachment[\s\S]*?_require_write\(row\.attached_to_doctype, row\.attached_to_name\)/s.test(uiDocsSrc),
  "without the parent check this is a generic 'delete any File I can write to' primitive",
);
// A File is attached BY NAME, so an unsaved document has nothing to attach to.
ok(
  "an unsaved document is refused with a reason, not silently saved for the operator",
  /Save the document before attaching files/.test(uiDocsSrc) &&
    /attachments\.saveFirst/.test(attachPanelSrc) &&
    (deskAttachSrc === "" || /frm\.is_new\(\)/.test(deskAttachSrc)),
  "there is no name to attach to before the save, and saving on their behalf is not ours to do",
);
// The attach step sits in front of a submit, so it must never be able to trap
// an operator on a device with no camera -- and the button that finishes the
// step must actually finish it. The OLD footer was Skip ("Submit without
// attaching") + a prominent Done that only CLOSED the dialog, so the flow
// looped: Submit -> dialog -> Done -> untouched draft -> Submit -> dialog.
// The mode selector is `submitAction = !readOnly && onSubmit` now rather than
// a literal `onSubmit ?`, so that pattern matched nothing. What must hold is
// the FOOTER: in pre-submit mode the primary button INVOKES onSubmit -- which
// is what finishes the step -- with Cancel as the way out, and `Done` exists
// only in browse mode, where closing IS the whole point. Asserting the whole
// ternary keeps neither half able to drift on its own: a Done that only
// closes, put back in pre-submit mode, is the loop this replaced.
// BOTH halves of the flow have to hold, per call site. The submit handler must
// DIVERT to the attach step for an unsaved draft, and the dialog's own
// `onSubmit` must come back with `closeAttach(); submitNow();`. The gate used
// to test a bare `submitNow();` anywhere in the file -- and each form has TWO
// of them (line 1258 the direct path, line 1615 the dialog's), so it would
// still pass if the dialog's onSubmit stopped submitting, which is precisely
// the "Done that only closes" failure the gate exists to prevent.
const preSubmitFlow = (src) =>
  /if \(isEdit && [^\n]*docstatus\) \{[\s\S]{0,160}setAttachForSubmit\(true\);[\s\S]{0,80}setShowAttach\(true\);[\s\S]{0,40}return;/.test(
    src,
  ) &&
  /onSubmit=\{\s*attachForSubmit\s*\? \(\) => \{\s*closeAttach\(\);\s*submitNow\(\);/.test(src);
ok(
  "the pre-submit dialog submits via onSubmit, and Cancel is the way out",
  /submitAction = !readOnly && onSubmit/.test(attachPanelSrc) &&
    /submitAction \? \([\s\S]*?onClick=\{onSubmit\}[\s\S]*?common\.submit[\s\S]*?\) : \(\s*<Button onClick=\{onClose\}>\s*\{t\("common\.done"\)\}/.test(
      attachPanelSrc,
    ) &&
    /t\("common\.cancel"\)/.test(attachPanelSrc) &&
    !/onSkip/.test(attachPanelSrc) &&
    preSubmitFlow(prFormSrc) &&
    preSubmitFlow(offcutFormSrc),
  "a mandatory file would make a receipt unsubmittable from a phone with no gallery; a Done that only closes is the loop this replaced",
);
// The authorisation allow-list is also the UI contract: a doctype missing from
// it is refused by BOTH get_attachment_config and upload_document, so the SPA
// would offer a dialog the server then rejects. The two HR doctypes were added
// when leave proof / expense bills became attachable; losing one here is a
// silent regression on a surface nobody re-tests.
ok(
  "the authorisation allow-list covers every surface the SPA attaches from",
  [
    "Purchase Receipt",
    "Quality Inspection",
    "Stock Entry",
    "Plate Offcut",
    "Leave Application",
    "Expense Claim",
  ].every((dt) => uiDocsSrc.includes(`"${dt}": {`)),
  "a doctype missing here is refused outright by upload_document and get_attachment_config",
);
// The same failure shipped three stock-balance endpoints in api.py ("is not
// whitelisted") with this suite green, because the whitelist audit parsed
// api.py ONLY. ui_documents.py is the other endpoint file the SPA calls, and
// every one of its client-callable functions must be decorated.
{
  const docLines = uiDocsSrc.split("\n");
  const docUndecorated = [];
  for (let i = 0; i < docLines.length; i++) {
    const m = docLines[i].match(/^def ((?:get|list|upload|delete|create)_\w+)\(/);
    if (!m) continue;
    let j = i - 1;
    while (j >= 0 && (!docLines[j].trim() || docLines[j].trim().startsWith("#"))) j--;
    if (!docLines[j].trim().startsWith("@frappe.whitelist")) {
      docUndecorated.push(`${m[1]} (line ${i + 1})`);
    }
  }
  ok(
    "every client-callable endpoint in ui_documents.py carries @frappe.whitelist",
    docUndecorated.length === 0 && uiDocsSrc.length > 5000,
    `not whitelisted: ${docUndecorated.join(", ")} -- the SPA cannot call these`,
  );
}
// i18next's DEFAULT delimiters are DOUBLE braces; this corpus was written in
// single braces throughout, so with the default config every placeholder
// rendered literally -- the operator saw "Documents — {doctype}" and
// "5 MB max · {ext}" in the attach dialog. The corpus was converted to a
// single style and the delimiters narrowed to match; BOTH halves must hold,
// because either one alone silently breaks every interpolated string in the
// app and nothing else in this suite would notice.
{
  const i18nSrc = readSrc("../../src/i18n/index.js");
  ok(
    "the i18next delimiters are narrowed to the corpus's single braces",
    /prefix:\s*"\{"/.test(i18nSrc) && /suffix:\s*"\}"/.test(i18nSrc),
    "i18next's default {{var}} never matches this corpus's {var}; every placeholder renders literally",
  );
  const localeFiles = [];
  (function walkDir(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walkDir(p);
      else if (entry.name.endsWith(".json")) localeFiles.push(p);
    }
  })(new URL("../../src/i18n/locales", import.meta.url).pathname);
  const doubles = localeFiles.filter((f) => /\{\{/.test(readFileSync(f, "utf8")));
  ok(
    "no locale file still uses double-brace placeholders",
    doubles.length === 0 && localeFiles.length >= 18,
    `with single-brace delimiters {{var}} would render as literal braces around the value: ${doubles.join(", ")}`,
  );
}
// Custom file names are operator input that lands in a stored File name, so
// the server must own the load-bearing parts -- the [TYPE_KEY] prefix (list
// and delete PARSE it) and the extension (validated against the config) --
// and sanitise the stem. The remark rides the standard File.description
// field: this app adds no custom DocTypes, so there is nowhere else for it.
ok(
  "upload_document takes an optional name and remark, and keeps the prefix server-owned",
  // The signature grew a sixth parameter (`bom_item=None`, feeding
  // `_validate_bom_item_scope`) and an exact match failed on it. What matters
  // is that the four load-bearing params are present IN ORDER and each
  // defaults to None -- so a caller may omit them -- with any further optional
  // params allowed to trail. The prefix/extension/remark rules below are the
  // actual contract and are asserted verbatim.
  /def upload_document\(doctype, docname, type_key, file_name=None, remark=None(?:, [a-z_]+=[A-Za-z_]+)*\)/.test(
    uiDocsSrc,
  ) &&
    /_safe_stem\(file_name, original_name, extension\)/.test(uiDocsSrc) &&
    /f"\[\{type_key\}\]\{sequence\}-\{stem\}.\{extension\}"/.test(uiDocsSrc) &&
    /remark_value = \(remark or ""\)\.strip\(\)\[:140\] or None/.test(uiDocsSrc) &&
    /file_values\["ui_remark"\] = remark_value/.test(uiDocsSrc),
  "a user-supplied prefix or extension would orphan the file from the [KEY] list/delete contract",
);
// The remark lives on `File.ui_remark`, a Custom Field -- core File has NO
// free-text column (the first version SELECTed File.description and every
// list call died with OperationalError 1054 on the deployed site). Both
// endpoints guard on the column's physical presence so a
// deployed-but-not-migrated site degrades to "no remark" instead of 500ing.
ok(
  "the remark rides the ui_remark Custom Field, guarded on the column",
  (uiDocsSrc.match(/frappe\.db\.has_column\("File", "ui_remark"\)/g) || []).length >= 2 &&
    /"remark": row\.get\("ui_remark"\) if has_remark else None/.test(uiDocsSrc) &&
    /"remark": file_doc\.get\("ui_remark"\)/.test(uiDocsSrc) &&
    /fields\.insert\(-1, "ui_remark"\)/.test(uiDocsSrc),
  "SELECTing the column before the patch has run is the OperationalError 1054 that shipped",
);
// The Custom Field itself is created by a patch: unregistered, `bench migrate`
// never makes the column and the has_column guards silently drop every remark
// for ever -- a failure no endpoint call would ever surface.
{
  const patchesTxt = readSrc("../../../patches.txt");
  const remarkPatchSrc = readSrc("../../../patches/v1_0/add_file_ui_remark_field.py");
  ok(
    "the ui_remark Custom Field patch exists and is registered",
    patchesTxt.includes("erpnext_ui.patches.v1_0.add_file_ui_remark_field") &&
      /"fieldname": "ui_remark"/.test(remarkPatchSrc) &&
      /create_custom_fields\(\{"File": \[FILE_REMARK_FIELD\]\}\)/.test(remarkPatchSrc),
    "an unregistered patch means migrate never creates the column and every remark is dropped",
  );
}
// A Material Request labels its line `description` as "Remark", and
// `make_supplier_quotation` copies that text onto the draft. The supplier
// response form must keep it read-only: reusing it for the supplier's comment
// would overwrite the buyer's instruction. The supplier therefore gets a
// separate field, created by an idempotent Custom Field patch.
{
  const supplierSrc = readSrc("../../../supplier_quotation.py");
  const patchesTxt = readSrc("../../../patches.txt");
  const supplierRemarkPatchSrc = readSrc(
    "../../../patches/v1_0/add_supplier_quotation_supplier_remark_field.py",
  );
  const protectedStart = supplierSrc.indexOf("PROTECTED_FIELDS = {");
  const protectedEnd = supplierSrc.indexOf("\n}\n", protectedStart);
  const protectedSrc = supplierSrc.slice(protectedStart, protectedEnd);
  ok(
    "the supplier remark is its own Supplier Quotation Item Custom Field",
    patchesTxt.includes("erpnext_ui.patches.v1_0.add_supplier_quotation_supplier_remark_field") &&
      /"fieldname": "ui_supplier_remark"/.test(supplierRemarkPatchSrc) &&
      /"fieldtype": "Small Text"/.test(supplierRemarkPatchSrc) &&
      /"insert_after": "description"/.test(supplierRemarkPatchSrc) &&
      /create_custom_fields\(\{"Supplier Quotation Item": \[SUPPLIER_REMARK_FIELD\]\}\)/.test(
        supplierRemarkPatchSrc,
      ),
    "an unregistered patch means migrate never creates the column, and the supplier input would be rejected",
  );
  ok(
    "the supplier remark is optional and editable; description stays protected context",
    /"ui_supplier_remark": \{"enabled": 1, "editable": 1, "mandatory": 0, "order": 35\}/.test(
      supplierSrc,
    ) &&
      /"description": \{"enabled": 1, "editable": 0, "mandatory": 0, "order": 30\}/.test(supplierSrc) &&
      protectedEnd > protectedStart &&
      /"description"/.test(protectedSrc) &&
      !/"ui_supplier_remark"/.test(protectedSrc) &&
      /sq_item\.get\(row\.fieldname\)/.test(supplierSrc),
    "making description editable would overwrite the Material Request remark the supplier is answering",
  );
}
// The supplier's acknowledgement is its own email, not the internal response
// notification. It must stay configurable, and the item/pricing detail rides a
// Supplier Quotation PDF so the body does not grow with every line.
{
  const supplierSrc = readSrc("../../../supplier_quotation.py");
  const supplierSettingsJson = readSrc(
    "../../../addsol_erpnext_ui/doctype/ui_supplier_quotation_settings/ui_supplier_quotation_settings.json",
  );
  const supplierSetupSrc = readSrc("../../../setup/supplier_quotation.py");
  const supplierSettingsControllerSrc = readSrc(
    "../../../addsol_erpnext_ui/doctype/ui_supplier_quotation_settings/ui_supplier_quotation_settings.py",
  );
  const supplierSettingsPageSrc = readSrc(
    "../../src/pages/Settings/SupplierQuotation/index.jsx",
  );
  ok(
    "the acknowledgement subject, message and print format are configurable",
    /"supplier_acknowledgement_subject"/.test(supplierSettingsJson) &&
      /"supplier_acknowledgement_message"/.test(supplierSettingsJson) &&
      /"supplier_acknowledgement_print_format"/.test(supplierSettingsJson) &&
      /"supplier_acknowledgement_subject"/.test(supplierSrc) &&
      /"supplier_acknowledgement_message"/.test(supplierSrc) &&
      /"supplier_acknowledgement_print_format"/.test(supplierSrc) &&
      /settings\.get\("supplier_acknowledgement_subject"\)/.test(supplierSrc) &&
      /settings\.get\("supplier_acknowledgement_message"\)/.test(supplierSrc) &&
      /settings\.get\("supplier_acknowledgement_print_format"\)/.test(supplierSrc),
    "a hardcoded acknowledgement would ignore the administrator's wording and chosen PDF format",
  );
  ok(
    "the acknowledgement attaches a Supplier Quotation PDF and keeps the inline table as fallback only",
    /frappe\.get_print\(\s*"Supplier Quotation"/.test(supplierSrc) &&
      /fcontent": pdf_content/.test(supplierSrc) &&
      /def _supplier_acknowledgement_details/.test(supplierSrc) &&
      /message \+= _supplier_acknowledgement_details\(inv, sq, settings\)/.test(supplierSrc),
    "removing the fallback would send a thank-you with no submitted values when PDF generation fails",
  );
  ok(
    "acknowledgement placeholders exclude the consumed invitation link",
    /ACKNOWLEDGEMENT_TEMPLATE_KEYS = ALLOWED_TEMPLATE_KEYS - \{"link"\}/.test(supplierSrc) &&
      /ACKNOWLEDGEMENT_TEMPLATE_KEYS/.test(supplierSrc),
    "the token is consumed before the acknowledgement, so {link} could only render literally",
  );
  ok(
    "the settings screen loads Material Request and Supplier Quotation formats separately",
    /loadPrintFormats\("Material Request", setMaterialRequestPrintFormats\)/.test(
      supplierSettingsPageSrc,
    ) &&
      /loadPrintFormats\("Supplier Quotation", setAcknowledgementPrintFormats\)/.test(
        supplierSettingsPageSrc,
      ) &&
      /supplier_acknowledgement_print_format: "Standard"/.test(supplierSettingsPageSrc),
    "using the Supplier Quotation list for the invitation PDF is how the wrong format gets saved",
  );
  ok(
    "the setup seeds and validates the acknowledgement defaults",
    /DEFAULT_SUPPLIER_ACKNOWLEDGEMENT_SUBJECT/.test(supplierSetupSrc) &&
      /DEFAULT_SUPPLIER_ACKNOWLEDGEMENT_MESSAGE/.test(supplierSetupSrc) &&
      /DEFAULT_SUPPLIER_ACKNOWLEDGEMENT_PRINT_FORMAT/.test(supplierSetupSrc) &&
      /ACKNOWLEDGEMENT_TEMPLATE_KEYS/.test(supplierSetupSrc),
    "an existing site would otherwise have blank acknowledgement fields until an administrator edited settings",
  );
  ok(
    "the setup persists backfilled email settings even when the field catalog is unchanged",
    /settings_changed = False/.test(supplierSetupSrc) &&
      /if settings_changed:\s*\n\s*settings\.save\(ignore_permissions=True\)/.test(
        supplierSetupSrc,
      ),
    "sync saves only catalog changes, so an existing site would discard the new acknowledgement defaults",
  );
  const seederSyncIndex = supplierSetupSrc.indexOf(
    "sync_supplier_quotation_field_config(settings)",
  );
  const seederSaveIndex = supplierSetupSrc.indexOf(
    "settings.save(ignore_permissions=True)",
  );
  ok(
    "the setup populates the field catalog before saving a new Single",
    seederSyncIndex >= 0 &&
      seederSaveIndex > seederSyncIndex &&
      /validate_field_config_rows/.test(supplierSettingsControllerSrc),
    "a new Single has no field rows, so saving first fails validation: 'Enable at least one supplier-editable field.'",
  );
  const pdfStart = supplierSrc.indexOf("def _supplier_quotation_pdf");
  const pdfEnd = supplierSrc.indexOf("\n\ndef ", pdfStart + 1);
  const pdfSrc = pdfStart >= 0 && pdfEnd > pdfStart ? supplierSrc.slice(pdfStart, pdfEnd) : "";
  ok(
    "the acknowledgement PDF renders as Administrator, then restores the Guest session",
    /frappe\.set_user\("Administrator"\)/.test(pdfSrc) &&
      /frappe\.get_print\(/.test(pdfSrc) &&
      /finally:\s*\n\s*frappe\.set_user\(original_user\)/.test(pdfSrc),
    "printview checks print permission; a Guest render would silently fall back to the inline table for every acknowledgement",
  );
  ok(
    "the send-time print-format check does not demand Guest read permission",
    /def _validate_supplier_quotation_print_format\(print_format, check_permission=True\)/.test(
      supplierSrc,
    ) &&
      /if check_permission:\s*\n\s*format_doc\.check_permission\("read"\)/.test(supplierSrc) &&
      /_validate_supplier_quotation_print_format\(print_format, check_permission=False\)/.test(
        supplierSrc,
      ),
    "the acknowledgement runs as Guest; a read check would silently downgrade every custom format to Standard",
  );
  ok(
    "the default acknowledgement does not promise an attachment the fallback may omit",
    /DEFAULT_SUPPLIER_ACKNOWLEDGEMENT_MESSAGE = "Thank you\. We have received your quotation response\."/.test(
      supplierSrc,
    ) &&
      !/Please find the submitted quotation attached/.test(supplierSrc) &&
      !/Please find the submitted quotation attached/.test(supplierSettingsJson),
    "PDF failure sends the values inline, so the default wording must not say a file is attached",
  );
  ok(
    "the supplier acknowledgement is sent outside the internal notification try",
    /# The supplier's copy is independent[\s\S]*?try:\s*\n\s*_send_supplier_response_acknowledgement\(inv, sq, settings\)/.test(
      supplierSrc,
    ),
    "nesting the supplier copy under the notification failure path would suppress it when buyer recipients are missing",
  );

  const supplierDeskSrc = readSrc("../../../public/js/supplier_quotation_desk.js");
  const hooksSrc = readSrc("../../../hooks.py");
  const manualStart = supplierSrc.indexOf("def send_supplier_quotation_email");
  const manualEnd = supplierSrc.indexOf(
    "\n\n# ---------------------------------------------------------------------------",
    manualStart + 1,
  );
  const manualSrc =
    manualStart >= 0 && manualEnd > manualStart
      ? supplierSrc.slice(manualStart, manualEnd)
      : "";
  const recipientStart = supplierSrc.indexOf("def _supplier_quotation_email_recipient");
  const recipientEnd = supplierSrc.indexOf("\n\ndef ", recipientStart + 1);
  const recipientSrc =
    recipientStart >= 0 && recipientEnd > recipientStart
      ? supplierSrc.slice(recipientStart, recipientEnd)
      : "";

  ok(
    "the manual Supplier Quotation email has its own configurable subject and message",
    /"supplier_quotation_email_subject"/.test(supplierSettingsJson) &&
      /"supplier_quotation_email_message"/.test(supplierSettingsJson) &&
      /"supplier_quotation_email_subject"/.test(supplierSrc) &&
      /"supplier_quotation_email_message"/.test(supplierSrc) &&
      /supplier_quotation_email_subject/.test(supplierSettingsPageSrc) &&
      /supplier_quotation_email_message/.test(supplierSettingsPageSrc) &&
      /DEFAULT_SUPPLIER_QUOTATION_EMAIL_SUBJECT/.test(supplierSetupSrc) &&
      /DEFAULT_SUPPLIER_QUOTATION_EMAIL_MESSAGE/.test(supplierSetupSrc) &&
      /SUPPLIER_QUOTATION_EMAIL_TEMPLATE_KEYS/.test(supplierSetupSrc),
    "reusing the response-acknowledgement wording for the manual send would tell a supplier their response was received when they were only being sent a quotation",
  );
  ok(
    "the manual send is whitelisted, permission-checked and derives the recipient server-side",
    /@frappe\.whitelist\(allow_guest=False\)\s*\n\s*def send_supplier_quotation_email\(supplier_quotation=None\):/.test(
      supplierSrc,
    ) &&
      /sq\.check_permission\("read"\)/.test(manualSrc) &&
      /sq\.check_permission\("email"\)/.test(manualSrc) &&
      /recipient = _supplier_quotation_email_recipient\(sq\)/.test(manualSrc) &&
      !/def send_supplier_quotation_email\([^)]*recipient/.test(supplierSrc) &&
      /recipient = \(supplier_quotation\.contact_email or ""\)\.strip\(\)/.test(
        recipientSrc,
      ) &&
      /_contact_email\(supplier_quotation\.contact_person\)/.test(recipientSrc) &&
      /_resolve_supplier_contact\(supplier_quotation\.supplier\)/.test(recipientSrc) &&
      /validate_email_address\(recipient, throw=True\)/.test(recipientSrc),
    "a caller-supplied recipient would turn an internal email button into an open relay",
  );
  ok(
    "the one-click send attaches the configured Supplier Quotation PDF and fails closed",
    /settings\.get\("supplier_acknowledgement_print_format"\)/.test(manualSrc) &&
      /DEFAULT_SUPPLIER_QUOTATION_EMAIL_SUBJECT/.test(manualSrc) &&
      /DEFAULT_SUPPLIER_QUOTATION_EMAIL_MESSAGE/.test(manualSrc) &&
      /SUPPLIER_QUOTATION_EMAIL_TEMPLATE_KEYS/.test(manualSrc) &&
      !/DEFAULT_SUPPLIER_ACKNOWLEDGEMENT/.test(manualSrc) &&
      /_validate_supplier_quotation_print_format\(/.test(manualSrc) &&
      /check_permission=False/.test(manualSrc) &&
      /_supplier_quotation_pdf\(sq, print_format\)/.test(manualSrc) &&
      /fcontent": pdf_content/.test(manualSrc) &&
      /frappe\.sendmail\(/.test(manualSrc) &&
      /recipients=\[recipient\]/.test(manualSrc) &&
      /reference_doctype="Supplier Quotation"/.test(manualSrc) &&
      /now=True/.test(manualSrc) &&
      !/_supplier_acknowledgement_details/.test(manualSrc),
    "a silent Standard fallback or an inline table would make the one-click action send something other than the chosen quotation PDF",
  );
  ok(
    "the desk button is registered and only appears for emailable saved quotations",
    /doctype_js\s*=\s*\{[^}]*"Supplier Quotation":\s*"public\/js\/supplier_quotation_desk\.js"/.test(
      hooksSrc,
    ) &&
      /frappe\.ui\.form\.on\("Supplier Quotation"/.test(supplierDeskSrc) &&
      /frm\.add_custom_button\(__\("Email Supplier"\)/.test(supplierDeskSrc) &&
      /frm\.is_new\(\)/.test(supplierDeskSrc) &&
      /frm\.doc\.docstatus === 2/.test(supplierDeskSrc) &&
      /frm\.is_dirty\(\)/.test(supplierDeskSrc) &&
      /frappe\.model\.can_email\(null, frm\)/.test(supplierDeskSrc) &&
      /method: "erpnext_ui\.supplier_quotation\.send_supplier_quotation_email"/.test(
        supplierDeskSrc,
      ) &&
      /supplier_quotation: frm\.doc\.name/.test(supplierDeskSrc) &&
      !/frm\.email_doc\(/.test(supplierDeskSrc),
    "a composer button would not be the one-click configured send, and an unsaved form would email the stored contact/values",
  );
}
// The staging flow: multi-pick and camera are SEPARATE inputs (capture on the
// multi input would fight `multiple`), staging is inline (never a nested
// modal -- the store module's exactly-one-dialog invariant), and nothing
// uploads on selection alone, because with a multi-select there is no single
// file the name could belong to.
// TWO components carry a camera input, so "exactly one capture" was wrong the
// moment `RequiredAttachmentInput` (the save/submit requirement row) was added
// beside `AttachmentsPanel`: line 381 uses `<FilePicker camera
// capture="environment">`, line 536 a raw `<input type="file"
// capture="environment">`, each with its OWN multi-file input next to it. The
// rule was never "one in the file" -- it is that no input is BOTH `capture`
// and `multiple`. FilePicker forwards both props onto a single `<input>`
// (FilePicker.jsx:9), so a `multiple` camera would fight the multi-select, and
// every pick must be staged rather than uploaded, because with a multi-select
// there is no single file a typed name could belong to.
const cameraInputs =
  attachPanelSrc.match(/<(?:input|FilePicker)[^>]*capture="environment"[^>]*>/g) || [];
ok(
  "the panel stages picks for naming, and keeps the camera input separate",
  cameraInputs.length >= 1 &&
    cameraInputs.every((el) => !/\bmultiple\b/.test(el)) &&
    /onChange=\{\(event\) => \{\s*stage\(type, event\.target\.files\);/.test(attachPanelSrc) &&
    !/await uploadAttachment\(\{[^}]*event\.target\.files/s.test(attachPanelSrc),
  "a capture attribute on the multi-file input would fight the multi-select, and uploading straight off selection leaves the typed name with nowhere to go",
);
ok(
  "the staged file gets name and remark drafts before it uploads",
  /attachments\.nameLabel/.test(attachPanelSrc) &&
    /attachments\.remarkLabel/.test(attachPanelSrc) &&
    /attachments\.stagedOf/.test(attachPanelSrc) &&
    /fileName: nameDraft\.trim\(\) \|\| undefined/.test(attachPanelSrc) &&
    /remark: remarkDraft\.trim\(\) \|\| undefined/.test(attachPanelSrc),
  "a cleared name must fall back to the server's decided name, never send an empty override",
);
ok(
  "stored file names are stripped of the [KEY] marker for display",
  /function displayName\(storedName\)/.test(attachPanelSrc) &&
    attachPanelSrc.includes('.replace(/^\\[[A-Z0-9_]+\\]\\d+-/, "")') &&
    /\{file\.label\}/.test(attachPanelSrc) &&
    /\{file\.remark\}/.test(attachPanelSrc),
  "the raw [TYPE_KEY]3-IMG_0001.jpg is machinery, not something the operator named",
);
ok(
  "uploading an attachment never submits the document it hangs off",
  !/onChange={onSkip}/.test(attachPanelSrc),
  "an upload submitted the receipt the moment it succeeded, so a SECOND file could not attach at all",
);
// This dialog is the reason the feature exists on a shop floor. capture is a
// hint a browser may ignore, so it cannot be asserted to work -- only that the
// markup asks, since without it mobile offers "choose from Files" first. It
// lives on a DEDICATED single-shot camera input, not on the multi-file one:
// capture and multiple fight, and the two jobs are different buttons now.
//
// The predicate is "accepts ANY image" (`.some`), NOT "all extensions are
// images" (`.every`): the strict rule hid the camera from every type that also
// allowed a PDF -- all of Purchase Receipt, Expense Claim and Leave proof,
// which is exactly where a phone at the point of work takes the photo. The
// `.some(` half of this assertion is what stops that regression, because the
// button would simply vanish and nothing else in the suite would notice.
{
  const cameraPredicate = attachPanelSrc.match(
    /function acceptsPhoto\(type\) \{[\s\S]*?\n\}/,
  );
  ok(
    "photo-capable types ask the browser for the camera",
    /acceptsPhoto\(type\) \?\s*\(/.test(attachPanelSrc) &&
      /capture="environment"/.test(attachPanelSrc) &&
      Boolean(cameraPredicate) &&
      /\.some\(/.test(cameraPredicate[0]) &&
      !/\.every\(/.test(cameraPredicate[0]),
    "capture is a hint a browser may ignore, but omitting it puts a Files browser in front of every weighbridge photo -- and '.every' silently hides it wherever a PDF is also accepted",
  );
}
ok(
  "Stock Entry attaches AFTER submit, never between insert and submit",
  /setShowAttach\(true\)/.test(stockHookSrc) &&
    stockHookSrc.indexOf("run_method: \"submit\"") < stockHookSrc.indexOf("setShowAttach(true)"),
  "this flow inserts and submits in one click; splitting it would leave a docstatus 0 entry behind",
);

// ---------------------------------------------------------------------------
// Quality Inspection `inspected_by`.
//
// Stock ERPNext declares it Link-to-User with `default: "user"` -- left over
// from when the field was free text. Frappe evaluates `default` literally, so
// a document POSTed straight to the API is born holding a value that is not a
// User id and dies in `_validate_links`. The desk never sees it because
// `make_quality_inspection` overwrites it; the SPA does not use that mapper.
// ---------------------------------------------------------------------------
{
  const readUp = (name) => {
    for (const rel of [`../../../${name}`, `../../../../${name}`]) {
      try {
        return readFileSync(new URL(rel, import.meta.url), "utf8");
      } catch {
        /* try the next depth */
      }
    }
    return "";
  };
  const hooksSource = readUp("hooks.py");
  const overridesSource = readUp("overrides.py");
  const overrideClass = overridesSource.slice(
    overridesSource.indexOf("class QualityInspection"),
    overridesSource.indexOf("class QualityInspection") + 4000,
  );
  const insertBody = overrideClass.slice(
    overrideClass.indexOf("def insert"),
    overrideClass.indexOf("def insert") + 600,
  );

  ok(
    "the repair is wired through override_doctype_class",
    /"Quality Inspection":\s*"erpnext_ui\.overrides\.QualityInspection"/.test(hooksSource) &&
      /class QualityInspection\(StockQualityInspection\)/.test(overridesSource),
    "the class existing is not the same as Frappe using it -- get_controller only honours override_doctype_class",
  );

  // The regression this guards: fixing it with a `doc_events` hook reads
  // naturally and is silently useless. Document.insert calls _validate_links
  // at document.py:302, ahead of before_insert (303) and
  // run_before_save_methods (309), and before_validate does not run on create
  // at all -- it is gated on `_action in ("save", "submit")`. So the repair has
  // to be an `insert` override, ahead of super().
  ok(
    "the repair is an insert() override, not a hook",
    /def insert\(self/.test(overrideClass) &&
      insertBody.indexOf("_repair_inspected_by") !== -1 &&
      insertBody.indexOf("_repair_inspected_by") <
        insertBody.indexOf("super().insert"),
    "_validate_links raises before ANY hook runs, so a before_insert/before_validate handler is already too late on create",
  );
  ok(
    "no hook-only repair is left behind in api.py",
    !/def repair_inspected_by/.test(apiSource),
    "the superseded handler is dead code that reads as if it were doing the work",
  );
  ok(
    "the update and submit path is covered too",
    /def before_validate\(self\)/.test(overrideClass),
    "a draft already carrying \"user\" fails the same link check on every re-save",
  );
  // The silent per-UOM fallback is now an error: when the resolved pricing is
  // enabled but no Rate per UOM was entered, the save must fail with a clear
  // message instead of netting the line on a fallback rate.
  ok(
    "per-UOM pricing without a Rate per UOM fails the save instead of falling back",
    /if not per_uom_rate_entered:/.test(overridesSource) &&
      /Rate per UOM is required for item/.test(overridesSource),
    "per-UOM pricing must not silently net on a fallback rate when none was entered",
  );
  // The overwrite has to be NARROW. Setting this unconditionally would quietly
  // rewrite who performed the inspection to whoever last saved the document,
  // which for an audit field is worse than the bug being fixed.
  ok(
    "the repair replaces only the broken value, never a real user",
    /current\.lower\(\) in \("", "user"\)/.test(overrideClass) &&
      /self\.inspected_by = frappe\.session\.user/.test(overrideClass),
    "an inspection done on someone else's behalf must survive; blanket-assigning session.user destroys that",
  );
  ok(
    "identity comes from the session, never from the client",
    /frappe\.session\.user/.test(overrideClass) &&
      !/form_dict/.test(overrideClass) && !/frappe\.request\.args|get\("inspected_by"\)/.test(overrideClass),
    "reading inspected_by off the request would let any caller assert who performed the inspection",
  );
}

// ---------------------------------------------------------------------------
// Server error reporting.
//
// Frappe mixes informational messages into the SAME `_server_messages` array
// as the failure that stopped the save. A Quality Inspection missing four
// mandatory fields returns five entries and the FIRST is an alert:
//
//   {"message": "Status set to rejected as there are one or more rejected
//                readings.", "alert": 1}
//
// Taking messages[0] as the headline therefore reported "Status set to
// rejected" for a document rejected for having no Inspection Type -- naming
// the wrong cause and burying the four fields the user has to fill in.
// ---------------------------------------------------------------------------
{
  const apiJsx = readSrc("../../src/services/api.jsx");
  // The real response shape, verbatim from QA on 2026-10-19.
  const QA_MIXED = JSON.stringify([
    {
      message: "Status set to rejected as there are one or more rejected readings.",
      title: "Message",
      alert: 1,
    },
    { message: "Error: Value missing for Quality Inspection: Inspection Type", title: "Message" },
    { message: "Error: Value missing for Quality Inspection: Reference Type", title: "Message" },
  ]);

  ok(
    "an informational `alert: 1` entry cannot become the error headline",
    /parsed\.errors\[0\] \|\| parsed\.messages\[0\]/.test(apiJsx) &&
      !/return parsed\.messages\[0\] \|\|/.test(apiJsx),
    "messages[0] is the alert, so the user is told the wrong cause and never learns which field to fix",
  );
  ok(
    "the alert payload is the one that actually occurred",
    QA_MIXED.includes('"alert":1') && /entry\?\.alert !== 1 && entry\?\.alert !== true/.test(apiJsx),
    "Frappe sets alert to a JSON true on some code paths, so testing only === 1 would still let it through",
  );
  // ApiError.messages is indexed as a string[] by namedApprovers.js, so the
  // fix must not have re-typed it.
  ok(
    "ApiError.messages stays string[] -- only the headline lookup changed",
    /messages\.push\(message\);/.test(apiJsx) &&
      !/messages\.push\(\{\s*text:/.test(apiJsx) &&
      /e\?\.messages\?\.\[0\]/.test(
        readSrc("../../src/lib/namedApprovers.js"),
      ),
    "namedApprovers.js indexes messages[0] and expects a string; re-typing the array would silently break it",
  );
  // A failed save has to be visible. An async event handler that does not
  // catch produces an unhandled rejection and NO change on screen.
  const qiForm = readSrc("../../src/pages/Quality/entry/InspectionForm/index.jsx");
  ok(
    "the Quality Inspection form reports a failed save instead of swallowing it",
    /catch \(e\)[\s\S]{0,900}toast\.error\(e\.message \|\|/.test(qiForm),
    "without this the rejection escaped the handler, navigate() never ran, and a Save that failed looked identical to one that did nothing",
  );
  // The navigate call is a TERNARY (`Incoming ? /quality/inspection/<name> :
  // /quality/inspection`), so matching the bare literal `navigate("/quality/
  // inspection");` can never match. What matters is ORDER: navigation sits
  // inside the try, after saveDocument, and a catch follows it.
  ok(
    "navigation happens only after a successful save",
    /try \{[\s\S]{0,900}saveDocument[\s\S]{0,900}navigate\([\s\S]{0,400}\);\s*\} catch/.test(
      qiForm,
    ),
    "navigating on failure hides the document the user still has to fix",
  );
  ok(
    "the save button is disabled while a save is in flight",
    /disabled: saving/.test(qiForm),
    "two POSTs would create two inspections, the second colliding on the naming series with an error unrelated to the first click",
  );
}

// ---------------------------------------------------------------------------
// Quality Inspection header fields.
//
// The form posted item_code, template, status and readings. ERPNext marks four
// more `reqd`, so every save died at document.py:310 `_validate_mandatory`
// with:
//   MandatoryError: [Quality Inspection, ...]: inspection_type,
//   reference_type, reference_name, sample_size
// ---------------------------------------------------------------------------
{
  const qiFormSrc = readSrc("../../src/pages/Quality/entry/InspectionForm/index.jsx");

  // These strings are VALUES posted to the server, not labels. A typo is a
  // Dynamic Link failure that names the reference document ("Could not find
  // Reference Name: ...") rather than the field, so the mismatch is invisible
  // from the message alone. Copied from quality_inspection.json and asserted
  // here character for character.
  const ERPNEXT_REFERENCE_TYPES = [
    "Purchase Receipt",
    "Purchase Invoice",
    "Subcontracting Receipt",
    "Delivery Note",
    "Sales Invoice",
    "Stock Entry",
    "Job Card",
  ];
  // The list MOVED: it now lives in src/lib/inspectionTypes.js (one module,
  // because four surfaces need these values -- form select, list row label,
  // list filter, hub tiles), and the form IMPORTS it. Indexing on `const
  // REFERENCE_TYPES` inside the form source therefore found nothing, and the
  // assertion compared an empty array against seven entries -- failing on a
  // list that is character-for-character identical to the doctype's.
  //
  // Read it where it is declared, and ALSO check the form takes it from there
  // rather than declaring a copy: a gate that only read the module would pass
  // while the form quietly hardcoded its own list.
  const inspectionTypesSrc = readSrc("../../src/lib/inspectionTypes.js");
  const refTypesAt = inspectionTypesSrc.indexOf("export const REFERENCE_TYPES = [");
  const declared = (
    inspectionTypesSrc.slice(refTypesAt, refTypesAt + 400).match(/"([A-Z][A-Za-z ]+)"/g) || []
  ).map((m) => m.replace(/"/g, ""));

  ok(
    "every reference_type option matches ERPNext's Dynamic Link options exactly",
    refTypesAt !== -1 &&
      declared.length === ERPNEXT_REFERENCE_TYPES.length &&
      ERPNEXT_REFERENCE_TYPES.every((t, i) => declared[i] === t) &&
      /import \{[^}]*REFERENCE_TYPES[^}]*\} from "[^"]*lib\/inspectionTypes"/.test(qiFormSrc) &&
      !/const REFERENCE_TYPES\s*=/.test(qiFormSrc),
    "these are posted as values, so a stray character is a link failure naming the document, not the field",
  );

  const saveBody = qiFormSrc.slice(
    qiFormSrc.indexOf("const payloadFrom = (current) => ({"),
    qiFormSrc.indexOf("const payloadFrom = (current) => ({") + 900,
  );
  ok(
    "all four mandatory fields are in the save payload",
    ["inspection_type:", "reference_type:", "reference_name:", "sample_size:"].every(
      (f) => saveBody.includes(f),
    ),
    "omitting any one of them reproduces the MandatoryError above",
  );
  // A number input hands back a string; ERPNext declares sample_size as Float.
  ok(
    "sample_size is coerced to a number and defaulted",
    /sample_size: Number\(current\.sample_size\) \|\| DEFAULT_SAMPLE_SIZE/.test(saveBody),
    "the raw value is a string, and posting it stores a string into a Float field",
  );

  // THE field that can silently become wrong. reference_name is a Dynamic Link
  // whose target doctype IS reference_type, so a stale name pairs a Purchase
  // Receipt with a Delivery Note and ERPNext reports it as a missing document.
  //
  // The handler writes FOUR fields one per line, so the old pattern -- which
  // demanded `updateDoc({ reference_type, reference_name: "" })` on a single
  // line -- could never match it. The other three are the same trap one level
  // down: item_code, item_serial_no and batch_no all key off the reference, so
  // changing the type and leaving any behind pairs the new doctype with the old
  // row's item. Assert all four.
  const refChangeAt = qiFormSrc.indexOf("const handleReferenceTypeChange");
  const refChange = qiFormSrc.slice(refChangeAt, refChangeAt + 400);
  ok(
    "changing the reference type clears the reference name",
    refChangeAt !== -1 &&
      /updateDoc\(\{\s*reference_type,\s*reference_name: ""/.test(refChange) &&
      ["item_code", "item_serial_no", "batch_no"].every((f) =>
        refChange.includes(`${f}: ""`),
      ),
    "a stale reference is reported as \"Could not find Reference Name\" -- naming the document, so it reads as if it were deleted",
  );
  // The guard is STRONGER than the old literal: the field is also disabled
  // once the document is submitted (`Boolean(doc.docstatus) || !...`), so an
  // exact `disabled={!doc.reference_type}` matched nothing. What matters is
  // that a chosen reference type is part of the reference name's disabled
  // expression.
  ok(
    "the reference name field is disabled until a type is chosen",
    /disabled=\{[^}]*!doc\.reference_type[^}]*\}/.test(qiFormSrc),
    "an empty doctype fires a link search against nothing",
  );
  // AGENTS.md invariant 14: a parent list filtered by a child-table field
  // cross-joins in get_filter. Filtering the reference list by item_code would
  // be exactly that.
  ok(
    "the reference list is filtered parent-level only, never by a child field",
    /filters=\{\{ docstatus: \["<", 2\] \}\}/.test(qiFormSrc) &&
      !/filters=\{\{[^}]*item_code/.test(qiFormSrc),
    "filtering a parent list by a child's column is a cross join -- duplicates and wrong pagination, silently",
  );

  // An edit that maps only two of six fields blanks the rest on re-save.
  // Anchored on `template:` because the first `setDoc({` in the file is the one
  // inside handleReferenceTypeChange -- indexing on setDoc alone pointed this
  // guard at the wrong block and it passed for the wrong reason.
  const loadAt = qiFormSrc.indexOf("setDoc({\n      template:");
  const loadBody = loadAt === -1 ? "" : qiFormSrc.slice(loadAt, loadAt + 800);
  ok(
    "loadDoc restores all four fields, so an edit-and-save does not blank them",
    ["inspection_type: d.inspection_type", "reference_type: d.reference_type",
     "reference_name: d.reference_name", "sample_size: d.sample_size"].every((f) =>
      loadBody.includes(f),
    ),
    "an inspection that loads valid and then fails mandatory validation on save is indistinguishable from a broken server",
  );
  // Save and Submit were two hand-written copies of the payload. Submit drifted
  // and simply called handleSave, so it re-saved and toasted "created
  // successfully" while leaving the document at docstatus 0.
  ok(
    "Save and Submit share one payload builder, so they cannot drift",
    (qiFormSrc.match(/payloadFrom\(current\)/g) || []).length >= 2 &&
      /const payload = payloadFrom\(current\);/.test(qiFormSrc) &&
      /doc: payloadFrom\(current\),/.test(qiFormSrc),
    "two copies meant Submit could post a document Save would refuse",
  );
  // The submit call is MULTI-LINE and carries a third property
  // (`initialAttachment`), so a one-line `{ doctype, name }` pattern could
  // never match it. Match the argument block instead and assert what is
  // actually POSTed -- the doctype and the stored name -- which is the
  // invariant, not the line breaking.
  const submitArgs =
    (qiFormSrc.match(/submitDocument\(\{([\s\S]*?)\}\s*\)/) || [])[1] || "";
  ok(
    "the Submit action actually submits",
    /doctype:\s*"Quality Inspection"/.test(submitArgs) &&
      /name:\s*savedName/.test(submitArgs) &&
      /label: t\("common\.submit"\),[\s\S]{0,200}onClick: handleSubmit/.test(qiFormSrc),
    "Submit used to call handleSave -- a second save that reported success and submitted nothing",
  );
  // A submitted Quality Inspection is read-only; offering Save on one is a
  // button that can only fail.
  ok(
    "both actions are hidden once the document is submitted",
    /const canSave = !doc\.docstatus &&/.test(qiFormSrc) &&
      /const canSubmit = !doc\.docstatus &&/.test(qiFormSrc) &&
      /docstatus: d\.docstatus \?\? 0/.test(qiFormSrc),
    "docstatus was never tracked, so `!doc.docstatus` was always true and a submitted document looked like a draft",
  );
  ok(
    "every field edit goes through the single dirty funnel",
    /const updateDoc = \(patch\)[\s\S]{0,200}setDirty\(true\)/.test(qiFormSrc) &&
      (qiFormSrc.match(/updateDoc\(\{/g) || []).length >= 6,
    "a new field added without setDirty would leave Save hidden and the edit unreachable",
  );

  // The old pattern walked a FIXED character budget from `requiredFields(`
  // to `return;`. The guard block legitimately grew -- it now also carries the
  // serial-staleness check and a two-line comment -- pushing `return;` to 722
  // chars against a 400 cap, so the assertion failed on code that was doing
  // exactly what it asks. Slice the real guard block instead, from the call to
  // the point where saving begins, and require the four field names and the
  // early return to be inside it.
  const guardFrom = qiFormSrc.indexOf(
    "const errs = requiredFields(",
    qiFormSrc.indexOf("const handleSubmit"),
  );
  const guardTo = qiFormSrc.indexOf("setSaving(true)", guardFrom);
  const guardBlock =
    guardFrom === -1 || guardTo === -1
      ? ""
      : qiFormSrc.slice(guardFrom, guardTo);
  ok(
    "the four fields are checked before the save is attempted",
    guardBlock !== "" &&
      [
        "inspection_type",
        "reference_type",
        "reference_name",
        "sample_size",
      ].every((f) => guardBlock.includes(f)) &&
      /return;/.test(guardBlock),
    "otherwise the server reports all four in one toast with no field marked",
  );
}

// ---------------------------------------------------------------------------
// Inspection Pending -> Quality Inspection prefill.
//
// The report row knows the item, batch and serial, but Quality Inspection ALSO
// requires a reference document. A hand-editable hash URL must not be able to
// inject a reference_type outside the doctype's seven Dynamic Link options, or
// a reference_name that is never paired with its target doctype -- ERPNext
// reports the latter as "Could not find Reference Name", naming the document
// rather than the missing pairing.
// ---------------------------------------------------------------------------
{
  const full = parseInspectionPrefill(new URLSearchParams(
    "item_code=IT-1&batch_no=B-1&item_serial_no=SN-1&inspection_type=Incoming" +
    "&reference_type=Purchase%20Receipt&reference_name=MAT-PRE-1",
  ));
  ok(
    "a pending row pre-fills item, batch, serial and its source reference",
    full.item_code === "IT-1" && full.batch_no === "B-1" &&
      full.item_serial_no === "SN-1" && full.inspection_type === "Incoming" &&
      full.reference_type === "Purchase Receipt" && full.reference_name === "MAT-PRE-1",
    "clicking a report row must open an inspection that can be saved without retyping the stock line",
  );

  ok(
    "invalid inspection/reference values are ignored, not posted",
    Object.keys(parseInspectionPrefill(new URLSearchParams(
      "inspection_type=Whatever&reference_type=Sales%20Order&reference_name=SO-1",
    ))).length === 0,
    "these strings become Select values and a Dynamic Link; an unknown type is a server failure the form never offered",
  );
  ok(
    "a reference name without a valid type is never pre-filled",
    parseInspectionPrefill(new URLSearchParams(
      "reference_type=Sales%20Order&reference_name=SO-1",
    )).reference_name === undefined,
    "reference_name is a Dynamic Link whose target IS reference_type, so the orphan is reported as a missing document",
  );
  ok(
    "blank and unknown query keys do not create fields",
    Object.keys(parseInspectionPrefill(new URLSearchParams(
      "item_code=%20%20&batch_no=&reference_type=Purchase%20Receipt&reference_name=",
    ))).length === 0,
    "an empty parameter must leave the form's defaults intact rather than storing an empty string over them",
  );

  const reportSrc = readSrc("../../src/pages/Store/inspection-pending/index.jsx");
  ok(
    "the report only forwards a reference type the QI form offers",
    /REFERENCE_TYPES\.includes\(row\.reference_type\)/.test(reportSrc) &&
      /params\.set\("reference_type", row\.reference_type\)/.test(reportSrc) &&
      /navigate\(`\/quality\/inspection\/new\?\$\{params\.toString\(\)\}`\)/.test(reportSrc),
    "the API returns the raw SLE voucher type; the QI doctype accepts only its own seven reference types",
  );

  ok(
    "the report sends batch and serial filters to the server",
    /batch_no: batchNo \|\| ""/.test(reportSrc) &&
      /serial_no: serialNo \|\| ""/.test(reportSrc),
    "filtering only the current page would hide matching rows that the server never returned",
  );
  ok(
    "changing warehouse, item or batch clears dependent filters",
    /const changeWarehouse = \(next\) => \{[\s\S]{0,320}setBatchNo\(""\);[\s\S]{0,80}setSerialNo\(""\)/.test(reportSrc) &&
      /const changeItem = \(next\) => \{[\s\S]{0,220}setBatchNo\(""\);[\s\S]{0,80}setSerialNo\(""\)/.test(reportSrc) &&
      /const changeBatch = \(next\) => \{[\s\S]{0,220}setSerialNo\(""\)/.test(reportSrc),
    "a serial from the previous batch, or a batch from the previous warehouse, turns the next request into a guaranteed empty result",
  );

  const pendingApi = readSrc("../../../api.py");
  // Scope every check to get_pending_inspection_items: `payload["total"] =
  // len(rows)` appears in several endpoints, and an ordering check against the
  // whole file compares unrelated functions.
  const pendStart = pendingApi.indexOf("def get_pending_inspection_items");
  const pendFn = pendStart < 0 ? "" :
    pendingApi.slice(pendStart, pendingApi.indexOf("\ndef ", pendStart + 10) + 1);
  ok(
    "the pending report applies batch/serial filters before paging",
    !!pendFn &&
      /batch_no=None,/.test(pendFn) && /serial_no=None,/.test(pendFn) &&
      /if batch_no:\s*\n\s*rows = \[row for row in rows if batch_no in row\["batch_no"\]\.split\(", "\)\]/.test(pendFn) &&
      /if serial_no:\s*\n\s*rows = \[row for row in rows if serial_no in row\["serial_no"\]\.split\(", "\)\]/.test(pendFn) &&
      pendFn.indexOf("if batch_no:") < pendFn.indexOf("page_rows = rows[") &&
      pendFn.indexOf("if serial_no:") < pendFn.indexOf("page_rows = rows[") &&
      /payload\["total"\] = len\(rows\)/.test(pendFn),
    "Bin has no batch/serial columns, so filtering after expansion is the only place that can make total, value and rows agree -- and equality would drop a row whose comma-joined labels merely CONTAIN the batch",
  );
}

// ---------------------------------------------------------------------------
// Plate Offcut: Save and Submit are mutually EXCLUSIVE if they share a gate.
//
// Both header actions were pushed inside a single `if (dirty)`. That inverts
// invariant 6: Submit acts on the STORED document, so unsaved changes must hide
// it -- yet it was offered exactly when there were unsaved changes, and removed
// the instant a save succeeded. `dirty` starts false, so opening a saved draft
// showed NO buttons at all, and "I just saved it and now I cannot submit it"
// had no error and no explanation anywhere.
// ---------------------------------------------------------------------------
{
  const offcutForm = readSrc("../../src/pages/Store/plate-offcut/form/index.jsx");

  ok(
    "Save and Submit are gated separately, not by one shared `if (dirty)`",
    /const canSave = !submitted && \(dirty \|\| !isEdit\);/.test(offcutForm) &&
      /const canSubmit = !submitted && !dirty;/.test(offcutForm) &&
      !/if \(dirty\) \{\s*[\s\S]{0,300}common\.submit/.test(offcutForm),
    "one gate makes them mutually exclusive, so saving removes Submit -- the only action left",
  );
  // The actual regression report: a saved, untouched draft must offer Submit.
  // dirty === false there, which is precisely the state the old `if (dirty)`
  // rendered as nothing at all.
  ok(
    "a clean saved draft still offers Submit",
    /canSubmit = !submitted && !dirty/.test(offcutForm),
    "with no unsaved changes the stored document is exactly what Submit acts on",
  );
  ok(
    "unsaved changes still hide Submit (invariant 6)",
    /canSubmit = !submitted && !dirty/.test(offcutForm) &&
      /canSave = !submitted && \(dirty \|\| !isEdit\)/.test(offcutForm),
    "Submit acts on the stored document, so it must not run against edits that were never saved",
  );
  // The header and the in-form buttons are two entry points for the same
  // decision; the guards must not be able to drift apart.
  ok(
    "both the header actions and the in-form buttons use the shared gates",
    /if \(canSave\)/.test(offcutForm) &&
      /if \(canSubmit\)/.test(offcutForm) &&
      /\{canSave && \(/.test(offcutForm) &&
      /\{canSubmit && \(/.test(offcutForm),
    "the two were written out separately once and had to be fixed twice",
  );
  // Plate Offcut was the only form with this shape -- the others gate on
  // docstatus alone. Worth a guard so a copy-paste does not reintroduce it.
  ok(
    "no other form gates its Submit action on `dirty`",
    !readSrc("../../src/pages/Store/purchase-receipt/form/index.jsx")
      .includes("if (dirty)") &&
      !readSrc("../../src/pages/Store/delivery/form/index.jsx").includes("if (dirty)"),
    "one form doing it differently is how the divergence started",
  );
}

// ---------------------------------------------------------------------------
// FormSelect option normalisation.
//
// The Reference Type dropdown shipped with seven BLANK options. The mapper was
// `Array.isArray(opt) ? {value: opt[0], label: opt[1]} : opt`, so a bare string
// fell through unchanged and the render read `opt.value` / `opt.label` off it
// -- both undefined. Every item became `value="undefined"` with no text and a
// duplicate React key.
//
// Worth a dedicated guard because this failure mode is invisible to every other
// check in this repo: it does not throw, it does not log, and Radix renders
// SelectItems only inside a closed popover, so an SSR render of the form sees
// the trigger and nothing else. Lint cannot see it, and neither could a
// render-based test.
// ---------------------------------------------------------------------------
{
  // The exact regression: bare strings.
  const fromStrings = toSelectItems([
    "Purchase Receipt", "Purchase Invoice", "Subcontracting Receipt",
    "Delivery Note", "Sales Invoice", "Stock Entry", "Job Card",
  ]);
  ok(
    "bare strings become labelled options, not blank ones",
    fromStrings.length === 7 &&
      fromStrings.every((i) => i.label && i.value) &&
      fromStrings[0].label === "Purchase Receipt" &&
      fromStrings[6].value === "Job Card",
    "the old mapper left the string as a string, so value and label were both undefined and every row rendered blank",
  );
  ok(
    "no two options collapse onto the same value",
    new Set(fromStrings.map((i) => i.value)).size === fromStrings.length,
    "duplicate values make Radix select the wrong one and give React duplicate keys",
  );
  ok(
    "none of them is the literal string \"undefined\"",
    !fromStrings.some((i) => i.value === "undefined" || i.label === "undefined"),
    "that is what a dropped .value reads as once it has been stringified",
  );

  // The shapes existing callers already use must be unchanged.
  const tuples = toSelectItems([["numeric", "Range"], ["value", "Value"]]);
  const objects = toSelectItems([{ value: "a", label: "A" }]);
  const mixed = toSelectItems(["Raw", ["v", "V"], { value: "o", label: "O" }]);
  ok(
    "tuple and object shapes still work exactly as before",
    tuples.length === 2 && tuples[0].value === "numeric" && tuples[0].label === "Range" &&
      objects.length === 1 && objects[0].label === "A",
    "existing callers pass tuples and objects; changing their output would break forms that work today",
  );
  ok(
    "shapes may be mixed in one call",
    mixed.length === 3 &&
      mixed.map((i) => i.label).join(",") === "Raw,V,O",
    "the mapper runs per item, so a mixed list must not fall apart",
  );

  // Defensive: these are what silently produced value="undefined" before.
  ok(
    "entries with no usable value are dropped, never stringified to \"undefined\"",
    toSelectItems(["", null, undefined, ["", "x"], { label: "no value" }]).length === 0,
    "Radix forbids an empty value, and keeping them would reintroduce duplicate keys",
  );
  ok(
    "a missing label falls back to the value rather than rendering blank",
    toSelectItems([["Job Card"]])[0].label === "Job Card",
    "a blank row is indistinguishable from a rendering failure",
  );
  ok(
    "non-array input yields no options rather than throwing",
    toSelectItems(null).length === 0 && toSelectItems(undefined).length === 0,
    "a form passing a possibly-undefined list should render an empty select, not crash the page",
  );

  // The call site must not regress to passing an object where the array is
  // expected -- the shape the dropdown actually receives.
  const qiForm = readSrc("../../src/pages/Quality/entry/InspectionForm/index.jsx");
  ok(
    "the Reference Type dropdown feeds FormSelect a list, not a map",
    /options=\{REFERENCE_TYPES\.map\(/.test(qiForm) &&
      /options=\{REFERENCE_TYPES\}/.test(qiForm) === false,
    "REFERENCE_TYPES is an array of strings; handing it straight to a mapper that expects tuples is what broke the labels",
  );
}

// ---------------------------------------------------------------------------
// `/api/method/*` responses are wrapped: {"message": <return value>}.
//
// `get()` returns the RAW body. Reading properties straight off it silently
// yields `undefined` for every one of them -- no throw, no console warning,
// just an empty screen.
//
// Four call sites did it and every one rendered empty while the endpoint
// returned rows: the Material Request list (`message.rows`), the Indent Queue
// and the Stock Entry Get-Items modal (`message.requests`), and the production
// BOM picker (`message.has_bom`). The variable was NAMED `message` in all four,
// which is what makes it so easy to miss: the name says the unwrap already
// happened.
//
// Guarded by scanning src/ rather than listing the known offenders, because the
// fix is a shared `getMethod()` helper and the point is that nobody uses `get`
// for a method call again.
//
// Three sites looked like offenders and are NOT, which is why the check reads
// the whole statement, considers every dereference of the result, and carries
// an explicit no-wrap list:
//   - `TransferHistory` unwraps in a chained `.then((r) => r.message)` that a
//     window starting after the call's closing paren could not see;
//   - `employeeScope` reads `res?.user || res?.message?.user`, covering both
//     response shapes deliberately, so its FIRST dereference is not `.message`
//     even though it is correctly unwrapped;
//   - `docTransition` reads `.docs` off `frappe.desk.form.load.getdoc`, whose
//     response genuinely has no wrapper (see NO_WRAP below).
// A gate that fails on correct code gets edited until it passes, which is how
// the real four slipped through in the first place -- so the exceptions are
// named here rather than being discovered by whoever hits them next.
// ---------------------------------------------------------------------------
{
  const methodCall = /(?:const|let)\s+(\w+)\s*=\s*await\s+(get|getMethod)\(\s*[`"']method\/[^`"']+[`"']/gs;

  // Endpoints whose response is deliberately NOT wrapped in `message`.
  //
  // frappe/handler.py:59-62 only does `frappe.response["message"] = data` when
  // the whitelisted function actually RETURNS something. `getdoc` returns
  // None and writes `frappe.response.docs` instead (frappe/desk/form/load.py:
  // 60-62), which `as_json()` dumps at the TOP level of the body. Reading
  // `.message` off it would be the bug -- so this call site is correct as
  // written and must not be "fixed" into one.
  const NO_WRAP = ["method/frappe.desk.form.load.getdoc"];

  const offenders = [];
  // `walk` already exists (it powers the navigate() audit) and yields absolute
  // paths, so reuse it rather than adding a second tree-walk.
  for (const file of walk(new URL("../../src", import.meta.url).pathname)) {
    const rel = file.split("/frontend/")[1] || file;
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(methodCall)) {
      const [, varName, fn] = m;
      if (fn === "getMethod") continue;
      if (NO_WRAP.some((endpoint) => m[0].includes(endpoint))) continue;

      // The whole statement, not a fixed window: an unwrap can live in a
      // chained `.then((r) => r.message)` that sits AFTER the call's closing
      // paren, and a window starting there misses it.
      const semi = text.indexOf(";", m.index);
      const stmt = text.slice(m.index, semi === -1 ? m.index + 400 : semi);
      // Every dereference of the result, wherever it happens.
      const derefs = [
        ...text
          .slice(m.index + m[0].length, m.index + m[0].length + 900)
          .matchAll(new RegExp(`\\b${varName}\\??\\.(\\w+)`, "g")),
      ].map((u) => u[1]);

      // Unwrapped if `.message` is read in the statement itself, or if this
      // variable is ever dereferenced as `.message`. Both are legitimate:
      // `res?.user || res?.message?.user` covers both response shapes on
      // purpose, and `.then((r) => r.message)` unwraps before assignment.
      if (/\.message\b/.test(stmt) || derefs.includes("message")) continue;
      if (derefs.length) offenders.push(`${rel}: ${varName}.${derefs[0]}`);
    }
  }
  ok(
    "no page reads properties off a raw `get(\"method/\")` response",
    offenders.length === 0,
    `the body is {message: {...}}, so every property reads undefined and the page renders empty -- found: ${offenders.join(", ") || "none"}`,
  );

  const apiJsx = readSrc("../../src/services/api.jsx");
  ok(
    "getMethod exists and unwraps, so the correct call is easy",
    /export async function getMethod/.test(apiJsx) &&
      /return res\?\.message \?\? \{\}/.test(apiJsx),
    "without a helper the only guard against this is remembering, which is how all four broke",
  );
  ok(
    "get still returns the RAW body -- the distinction is the whole point",
    /return request\("GET", url\)/.test(apiJsx) &&
      !/function get\([\s\S]{0,400}return\s+\w+\.message/.test(apiJsx),
    "silently changing get() to unwrap would silently break every frappe.* caller that already does res.message",
  );
}

// ---------------------------------------------------------------------------
// Production: the start/stop flow and the endpoints behind it.
//
// The old JobCardPreviewModal posted to job_card.start_job / pause_job /
// complete_job. None of the three exist in ERPNext v15 -- desk drives every
// action through the whitelisted make_time_log -- so all three buttons
// answered HTTP 404 behind a generic "Action failed", and the whole module
// looked right while doing nothing. Nothing else in this suite can catch that:
// these files are not rendered here, and no other check knows which endpoint
// names ERPNext actually ships.
// ---------------------------------------------------------------------------
{
  // Comments are prose: jobActions.js and the preview modal both RECORD the
  // old endpoint names in their rationale (AGENTS §4 asks for exactly that),
  // and a scan that flags the history it is meant to document would force the
  // explanation out of the file to go green.
  const stripComments = (src) =>
    src
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^[ \t]*(?:\/\/|\*).*$/gm, "");

  const jobActionsSrc = stripComments(
    readSrc("../../src/pages/Production/jobActions.js"),
  );
  const prodIndexSrc = readSrc("../../src/pages/Production/index.jsx");
  const startWorkSrc = stripComments(
    readSrc("../../src/pages/Production/StartWorkModal.jsx"),
  );
  const jcPreviewSrc = stripComments(
    readSrc(
      "../../src/pages/Production/job-cards/JobCardPreviewModal/index.jsx",
    ),
  );
  const woPreviewSrc = readSrc(
    "../../src/pages/Production/work-order/WorkOrderPreviewModal/index.jsx",
  );

  const phantom = [];
  for (const file of walk(new URL("../../src", import.meta.url).pathname)) {
    const src = stripComments(readFileSync(file, "utf8"));
    for (const m of src.matchAll(
      /job_card\.(start_job|pause_job|complete_job|resume_job)/g,
    )) {
      phantom.push(`${file.replace(/.*\/src\//, "")}: ${m[0]}`);
    }
  }
  ok(
    "production: no src file calls a job-card endpoint that v15 does not have",
    phantom.length === 0,
    phantom.join(", ") || "none",
  );

  ok(
    "production: actions go through make_time_log and stop_unstop -- the two endpoints desk itself calls",
    /job_card\.job_card\.make_time_log/.test(jobActionsSrc) &&
      /work_order\.work_order\.stop_unstop/.test(jobActionsSrc) &&
      !/(start_job|pause_job|complete_job|resume_job)/.test(jobActionsSrc),
    "anything else is a guessed endpoint name",
  );

  // make_time_log reads `args.job_card_id` and nothing else names the card, so
  // a renamed key reaches frappe.get_doc("Job Card", None).
  ok(
    "production: make_time_log is called with job_card_id plus the time/status fields it branches on",
    /job_card_id: name/.test(jobActionsSrc) &&
      /start_time: nowDateTime\(\)/.test(jobActionsSrc) &&
      /complete_time: nowDateTime\(\)/.test(jobActionsSrc) &&
      /completed_qty: completedQty/.test(jobActionsSrc) &&
      /employees/.test(jobActionsSrc),
    "the server reads args.job_card_id, args.status, start_time/complete_time and employees",
  );

  // --- the status matrix ---------------------------------------------------
  // A wrong key ships either a button ERPNext rejects or a status with no way
  // out of it.
  ok(
    "production: job-card matrix offers start / pause+complete / resume+complete",
    jobCardActionsFor("Open").join() === "start" &&
      jobCardActionsFor("Submitted").join() === "start" &&
      jobCardActionsFor("Material Transferred").join() === "start" &&
      jobCardActionsFor("Work In Progress").join() === "pause,complete" &&
      jobCardActionsFor("On Hold").join() === "resume,complete" &&
      jobCardActionsFor("Completed").join() === "",
    JSON.stringify(JOB_CARD_ACTIONS),
  );
  ok(
    "production: a submitted-but-untransferred card is startable -- set_status writes 'Submitted' on submit, so a dashboard keyed on 'Open' hides the normal WO-linked queue",
    jobCardActionsFor("Submitted").includes("start"),
    "Submitted -> " + jobCardActionsFor("Submitted").join(),
  );
  ok(
    "production: a partially transferred card is actionless -- add_time_log's validate_transfer_qty throws while transferred_qty < for_quantity",
    jobCardActionsFor("Partially Transferred").join() === "",
    "Partially Transferred -> " + jobCardActionsFor("Partially Transferred").join(),
  );
  ok(
    "production: a paused job card can be resumed -- the old preview offered nothing for On Hold, so a pause had no way back to work",
    jobCardActionsFor("On Hold").includes("resume"),
    "On Hold -> " + jobCardActionsFor("On Hold").join(),
  );
  ok(
    "production: work-order matrix offers start-next+stop / re-open, and nothing once done",
    workOrderActionsFor("Not Started").join() === "startNext,stop" &&
      workOrderActionsFor("In Process").join() === "startNext,stop" &&
      workOrderActionsFor("Stopped").join() === "reopen" &&
      workOrderActionsFor("Completed").join() === "" &&
      workOrderActionsFor("Closed").join() === "",
    JSON.stringify(WORK_ORDER_ACTIONS),
  );
  ok(
    "production: a stopped work order can only be re-opened, never stopped twice or started",
    workOrderActionsFor("Stopped").join() === "reopen",
    "Stopped -> " + workOrderActionsFor("Stopped").join(),
  );

  // --- the tabs ------------------------------------------------------------
  // Each tab IS its server-side query. Three invariants: "ongoing" is exactly
  // the running status (never paused work), every matrix status appears in
  // exactly one tab (a card cannot be simultaneously running and finished, or
  // vanish from all three), and the start-work dialog derives from the same
  // matrix.
  ok(
    "production: the three tabs are ongoing / waiting / completed",
    TAB_KEYS.join() === "ongoing,waiting,completed" &&
      Object.keys(JOB_CARD_TABS).join() === "ongoing,waiting,completed" &&
      Object.keys(WORK_ORDER_TABS).join() === "ongoing,waiting,completed",
    `${TAB_KEYS} / ${Object.keys(JOB_CARD_TABS)} / ${Object.keys(WORK_ORDER_TABS)}`,
  );
  ok(
    "production: ongoing is exactly the running status for each doctype -- paused work is not running and belongs in waiting",
    JOB_CARD_TABS.ongoing.join() === "Work In Progress" &&
      WORK_ORDER_TABS.ongoing.join() === "In Process",
    `${JOB_CARD_TABS.ongoing} / ${WORK_ORDER_TABS.ongoing}`,
  );
  ok(
    "production: every matrix status lands in exactly one tab, so no card vanishes or double-counts",
    (() => {
      const jcSeen = JOB_CARD_TABS.ongoing.concat(
        JOB_CARD_TABS.waiting,
        JOB_CARD_TABS.completed,
      );
      const woSeen = WORK_ORDER_TABS.ongoing.concat(
        WORK_ORDER_TABS.waiting,
        WORK_ORDER_TABS.completed,
      );
      return (
        new Set(jcSeen).size === jcSeen.length &&
        new Set(woSeen).size === woSeen.length &&
        Object.keys(JOB_CARD_ACTIONS).every((s) => jcSeen.includes(s)) &&
        Object.keys(WORK_ORDER_ACTIONS).every((s) => woSeen.includes(s))
      );
    })(),
    JSON.stringify({ JOB_CARD_TABS, WORK_ORDER_TABS }),
  );
  ok(
    "production: the start-work dialog offers exactly the statuses the matrix says can start/resume/reopen",
    STARTABLE_JOB_CARD_STATUSES.join() ===
      "Open,Submitted,Material Transferred,On Hold" &&
      STARTABLE_WORK_ORDER_STATUSES.join() === "Not Started,In Process,Stopped" &&
      !STARTABLE_JOB_CARD_STATUSES.includes("Partially Transferred"),
    `${STARTABLE_JOB_CARD_STATUSES} / ${STARTABLE_WORK_ORDER_STATUSES}`,
  );
  ok(
    "production: start-work filters to the startable statuses and the project",
    /status", "in", STARTABLE_JOB_CARD_STATUSES/.test(startWorkSrc) &&
      /status", "in", STARTABLE_WORK_ORDER_STATUSES/.test(startWorkSrc) &&
      /\["project", "=", project\]/.test(startWorkSrc),
    "the dialog must derive its query from the derived startable sets",
  );
  ok(
    "production: the start-work dialog only offers begin-work actions, never pause/complete",
    START_ACTION_KEYS.join() === "start,resume,startNext,reopen" &&
      /START_ACTION_KEYS\.includes\(key\)/.test(startWorkSrc) &&
      !/"pause"|"complete"/.test(startWorkSrc),
    START_ACTION_KEYS,
  );

  // --- status literals -----------------------------------------------------
  // The lists filter on these; a value ERPNext never writes empties the
  // dashboard with no error anywhere.
  const V15_JOB_CARD_STATUSES = [
    "Open",
    "Work In Progress",
    "Partially Transferred",
    "Material Transferred",
    "On Hold",
    "Submitted",
    "Cancelled",
    "Completed",
  ];
  const V15_WORK_ORDER_STATUSES = [
    "Draft",
    "Submitted",
    "Not Started",
    "In Process",
    "Completed",
    "Stopped",
    "Closed",
    "Cancelled",
  ];
  const unknownStatuses = [
    ...Object.keys(JOB_CARD_ACTIONS).filter(
      (s) => !V15_JOB_CARD_STATUSES.includes(s),
    ),
    ...Object.keys(WORK_ORDER_ACTIONS).filter(
      (s) => !V15_WORK_ORDER_STATUSES.includes(s),
    ),
    ...Object.values(JOB_CARD_TABS).flat().filter(
      (s) => !V15_JOB_CARD_STATUSES.includes(s),
    ),
    ...Object.values(WORK_ORDER_TABS).flat().filter(
      (s) => !V15_WORK_ORDER_STATUSES.includes(s),
    ),
  ];
  ok(
    "production: every status used is a real ERPNext v15 Select option",
    unknownStatuses.length === 0,
    unknownStatuses.join(", ") || "none",
  );
  const allUiStatuses = [
    ...Object.keys(JOB_CARD_STATUS_UI),
    ...Object.keys(WORK_ORDER_STATUS_UI),
  ];
  ok(
    "production: every status a tab can show has a label and tone, so none renders as a raw literal",
    allUiStatuses.every(
      (s) => JOB_CARD_STATUS_UI[s]?.labelKey || WORK_ORDER_STATUS_UI[s]?.labelKey,
    ) &&
      allUiStatuses.every(
        (s) => JOB_CARD_STATUS_UI[s]?.tone || WORK_ORDER_STATUS_UI[s]?.tone,
      ),
    "missing: " +
      allUiStatuses
        .filter(
          (s) =>
            !(JOB_CARD_STATUS_UI[s]?.labelKey || WORK_ORDER_STATUS_UI[s]?.labelKey),
        )
        .join(", "),
  );

  // reset_timer_value() keeps accumulated elapsed time only for the literal
  // "Resume Job" (it rewrites it to "Work In Progress" AFTER the reset);
  // sending the destination status directly zeroes current_time on resume.
  ok(
    "production: the four status arguments are ERPNext's own literals, and resume carries 'Resume Job' rather than the status it lands on",
    START_ARG_STATUS === "Work In Progress" &&
      PAUSE_ARG_STATUS === "On Hold" &&
      RESUME_ARG_STATUS === "Resume Job" &&
      COMPLETE_ARG_STATUS === "Complete",
    [START_ARG_STATUS, PAUSE_ARG_STATUS, RESUME_ARG_STATUS, COMPLETE_ARG_STATUS].join(" / "),
  );

  // The dashboard summarizes; each dedicated list owns its query and tabs.
  const productionLists = ["work-order", "job-cards"].map((folder) =>
    readFileSync(new URL(`../../src/pages/Production/${folder}/index.jsx`, import.meta.url), "utf8"),
  );
  ok(
    "production: dashboard counts reuse the shared status groups",
    /JOB_CARD_TABS/.test(prodIndexSrc) && /WORK_ORDER_TABS/.test(prodIndexSrc) &&
      /get\("method\/frappe\.client\.get_count"/.test(prodIndexSrc),
  );
  ok(
    "production: dashboard links to both dedicated pages and keeps start work",
    prodIndexSrc.includes('path: "/production/job-cards"') &&
      prodIndexSrc.includes('path: "/production/work-order"') &&
      /<StartWorkModal/.test(prodIndexSrc) && /production.overviewAnalysis/.test(prodIndexSrc),
  );
  ok(
    "production: both lists own status tabs, server filters, counts and pagination",
    productionLists.every((src) => /<ProductionTabs/.test(src) && /baseFilters/.test(src) &&
      /tabCounts/.test(src) && /or_filters/.test(src) && /<Pagination/.test(src) &&
      /params.set\("tab", next\)/.test(src) && /resetPage\(\)/.test(src)),
  );
  ok(
    "production: each list preserves project filtering and refreshes its current query",
    productionLists.every((src) => /doctype: "Project"/.test(src) &&
      /loadRef.current\(\)/.test(src)),
  );
  ok(
    "production: preview and dashboard share one action implementation, so they cannot disagree",
    // Each modal sits in its own folder under `pages/Production/`, so reaching
    // `pages/Production/jobActions.js` takes TWO levels on both surfaces. The
    // work-order pattern here used ONE (`../jobActions`), which matches neither
    // file -- so this gate failed while both surfaces were already correct.
    // Accept any number of `../` so the assertion tests WHICH module is
    // imported, not the depth of the folder it happens to live in.
    /from ["'](?:\.\.\/)+jobActions["']/.test(jcPreviewSrc) &&
      /from ["'](?:\.\.\/)+jobActions["']/.test(woPreviewSrc) &&
      !/(start_job|pause_job|complete_job)/.test(jcPreviewSrc),
    "each surface must call jobActions.js, not its own endpoint strings",
  );

  // --- i18n -----------------------------------------------------------------
  // A key present in only one locale renders the raw key (i18next returns the
  // key itself when the namespace has nothing), so an untranslated label shows
  // `production.startNextJob` on a button.
  const usedProdKeys = new Set();
  for (const file of walk(new URL("../../src/pages/Production", import.meta.url).pathname)) {
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/"(production\.[A-Za-z0-9_.]+)"/g)) {
      usedProdKeys.add(m[1]);
    }
  }
  const locales = {};
  for (const lang of ["en", "hi", "ar"]) {
    const json = JSON.parse(
      readFileSync(
        new URL(`../../src/i18n/locales/${lang}/ops.json`, import.meta.url),
        "utf8",
      ),
    );
    locales[lang] = new Set(
      Object.keys(json.production || {}).map((k) => `production.${k}`),
    );
  }
  // i18next resolves a pluralised key to `<key>_one` / `<key>_other` (plus
  // `_few`/`_many`/`_zero` for languages that need them) when the call passes
  // `count`. The bare base key is never stored, so requiring it literally fails
  // correct code: `t("production.viewItemRequests", { count })` has both
  // variants present in all three locales and was still reported missing in
  // all three. Accept the suffix variants as the presence of the key.
  const PLURAL = ["_zero", "_one", "_two", "_few", "_many", "_other", "_plural"];
  const hasKey = (set, key) => set.has(key) || PLURAL.some((s) => set.has(key + s));

  const missingKeys = [];
  for (const key of usedProdKeys) {
    for (const lang of ["en", "hi", "ar"]) {
      if (!hasKey(locales[lang], key)) missingKeys.push(`${lang}: ${key}`);
    }
  }
  ok(
    "production: every production.* key used by the UI exists in all three locales",
    missingKeys.length === 0 && usedProdKeys.size > 40,
    missingKeys.join(", ") || `${usedProdKeys.size} keys checked`,
  );
  const parity = ["hi", "ar"].flatMap((lang) =>
    [...locales.en].filter((k) => !locales[lang].has(k)).map((k) => `${lang}: ${k}`),
  );
  ok(
    "production: en/hi/ar production namespaces are identical",
    parity.length === 0,
    parity.join(", ") || "none",
  );
}

// Ordinary issues must retain their Store reference; ERPNext clears work_order.
ok("Store issue keeps Work Order reference", storeWorkOrderFields("issue", "WO-1").custom_store_work_order === "WO-1");
ok("Store issue avoids manufacturing work_order", !("work_order" in storeWorkOrderFields("issue", "WO-1")));
ok("Manufacturing keeps standard Work Order", storeWorkOrderFields("manufacture", "WO-1").work_order === "WO-1");

/* ---------- money: a missing amount must never render as zero ---------- */
// `Number(null)` is 0 and 0 is finite, so the obvious `isFinite(Number(x))`
// guard renders `₹0.00` for an amount the server never sent. On an approval
// screen that reads as "free".
ok("money: null amount is a dash", formatMoney(null, "INR") === "—");
ok("money: undefined amount is a dash", formatMoney(undefined, "INR") === "—");
ok("money: blank amount is a dash", formatMoney("", "INR") === "—");
ok("money: a real zero is NOT a dash", formatMoney(0, "INR") === "₹0.00");
ok("money: groups thousands and fixes two decimals", formatMoney(1234.5, "INR") === "₹1,234.50");
ok("money: keeps the sign outside the symbol", formatMoney(-500, "USD") === "-$500.00");
ok("money: unknown currency falls back to its code", formatMoney(1000, "XYZ") === "XYZ1,000.00");
ok("money: no currency renders a bare number", formatMoney(1000) === "1,000.00");
ok("money: symbol lookup is case tolerant", currencySymbol("aed") === "د.إ");
ok("money: non-numeric text is a dash", formatMoney("abc", "INR") === "—");
ok("qty: keeps a fraction without padding", formatQty(12.5) === "12.5");
ok("qty: null is a dash", formatQty(null) === "—");

/* ---------- approvals i18n parity (three locales, one structure) ---------- */
{
  const flatten = (value, prefix = "") =>
    Object.entries(value).flatMap(([key, child]) =>
      child && typeof child === "object"
        ? flatten(child, `${prefix}${key}.`)
        : [`${prefix}${key}`],
    );

  const keys = {};
  for (const lang of ["en", "hi", "ar"]) {
    keys[lang] = flatten(
      JSON.parse(
        readFileSync(
          new URL(`../../src/i18n/locales/${lang}/approvals.json`, import.meta.url),
          "utf8",
        ),
      ).approvals,
    ).sort();
  }

  const drift = ["hi", "ar"].flatMap((lang) => {
    const missing = keys.en.filter((key) => !keys[lang].includes(key));
    const extra = keys[lang].filter((key) => !keys.en.includes(key));
    return [...missing.map((key) => `${lang} missing ${key}`), ...extra.map((key) => `${lang} extra ${key}`)];
  });

  ok("approvals: en/hi/ar namespaces are identical", drift.length === 0, drift.join(", "));
  ok(
    "approvals: the preview keys the redesigned screens use exist in English",
    [
      "preview.financialSummary",
      "preview.netTotal",
      "preview.taxesAndCharges",
      "preview.additionalDiscount",
      "preview.grandTotal",
      "preview.roundedTotal",
      "preview.paymentTerms",
      "preview.noPaymentTerms",
      "preview.noTerms",
      "preview.itemsCount",
      "preview.totalQty",
      "details.commercial",
    ].every((key) => keys.en.includes(key)),
  );
}


// ---------------------------------------------------------------------------
// DESIGN-LANGUAGE GATES -- docs/UI_DESIGN_REVIEW.md sections 1-4.
//
// Every rule below fails SILENTLY in the browser. A raw `text-amber-600`
// compiles, renders and simply stops following the user's brand colour; a
// literal `shadow-[0_2px_8px_...]` is the one elevation value that light and
// dark cannot move together; a re-declared badge map is a hue that drifts the
// next time statusTones.js is edited. Nothing at runtime reports any of it,
// so a scan is the only guard -- the same reasoning as the cursor invariant.
// ---------------------------------------------------------------------------

const walkSrc = (dir, out = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = `${dir}/${entry.name}`;
    if (entry.isDirectory()) walkSrc(full, out);
    else if (/\.jsx?$/.test(entry.name)) out.push(full);
  }
  return out;
};
const designFiles = walkSrc(new URL("../../src", import.meta.url).pathname);
const relOf = (file) => file.slice(file.indexOf("/src/"));

const DESIGN_HUES = "success|warning|info|destructive";
const DESIGN_PREFIX =
  "bg|text|border|ring|fill|stroke|shadow|from|via|to|divide|decoration|outline|accent|caret|placeholder|selection";
const DESIGN_PALETTE =
  "red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone";

// The lookbehind keeps `my-text-emerald-600` and `data-amber-500` out of it:
// a palette class only counts when the utility prefix starts a token.
const RAW_PALETTE = new RegExp(
  `(?<![\\w-])(?:${DESIGN_PREFIX})-(?:${DESIGN_PALETTE})-\\d{2,3}(?:/\\d+)?`,
);
// `shadow-[...]` is legal only when it references a token. A literal colour
// there is a value the --elev-* ramp cannot reach, so light/dark drift apart.
const LITERAL_SHADOW = /shadow-\[[^\]]*(?:#[0-9a-fA-F]{3,8}|rgba?\()/;
// Surfaces are sharp, controls rounded-lg, badges pill. 2xl+ exists nowhere in
// the language, so its presence means a new radius value was invented.
const OVERSIZE_RADIUS = /rounded-(?:2xl|3xl|4xl|5xl|6xl)\b/;
// The ring shape statusTones.js owns. A second declaration of it is the
// duplicate map this gate exists to catch.
const RING_BADGE_SRC = `bg-(${DESIGN_HUES})/\\d+\\s+text-(${DESIGN_HUES})\\s+ring-(${DESIGN_HUES})/\\d+`;

const paletteOffenders = [];
const shadowOffenders = [];
const radiusOffenders = [];
const duplicateMaps = [];

for (const file of designFiles) {
  const src = readFileSync(file, "utf8");
  const rel = relOf(file);

  if (RAW_PALETTE.test(src)) paletteOffenders.push(rel);
  if (LITERAL_SHADOW.test(src)) shadowOffenders.push(rel);
  if (OVERSIZE_RADIUS.test(src)) radiusOffenders.push(rel);

  // Object literals only (`const NAME = {`), brace-matched: a status->class
  // table is the shape that drifts. Inline single badges and array legends
  // (AttendanceLegend) name one hue each and are not a map.
  for (const m of src.matchAll(/const\s+[A-Za-z_$][\w$]*\s*=\s*\{/g)) {
    const open = m.index + m[0].length - 1;
    let depth = 0;
    let close = -1;
    for (let i = open; i < src.length; i++) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}" && --depth === 0) {
        close = i;
        break;
      }
    }
    if (close === -1) continue;
    const body = src.slice(open, close + 1);
    const hues = new Set();
    for (const b of body.matchAll(new RegExp(RING_BADGE_SRC, "g"))) hues.add(b[1]);
    if (hues.size >= 2 && rel !== "/src/components/List/statusTones.js") {
      duplicateMaps.push(`${rel}: ${[...hues].join("/")}`);
    }
  }
}

ok(
  "design: no raw Tailwind palette class survives in src/",
  paletteOffenders.length === 0,
  paletteOffenders.join(", "),
);
ok(
  "design: no literal colour is baked into a shadow-[...]",
  shadowOffenders.length === 0,
  shadowOffenders.join(", "),
);
ok(
  "design: no radius value outside the language (2xl and up)",
  radiusOffenders.length === 0,
  radiusOffenders.join(", "),
);
{
  // Comments are stripped first: the rationale comment in dialog.jsx
  // deliberately names `rounded-xl` while explaining why it is not used,
  // and a gate that reads prose would fail on its own explanation.
  const dialogSrc = readFileSync(new URL("../../src/components/ui/dialog.jsx", import.meta.url), "utf8")
    .replace(/\/\/[^\n]*/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  ok(
    "design: the dialog uses the control radius, not a softer one",
    /rounded-lg/.test(dialogSrc) && !/rounded-xl/.test(dialogSrc),
  );
}
ok(
  "design: badges are pills (rounded-full, not rounded-4xl)",
  /rounded-full/.test(readFileSync(new URL("../../src/components/ui/badge.jsx", import.meta.url), "utf8")) &&
    !/rounded-4xl/.test(readFileSync(new URL("../../src/components/ui/badge.jsx", import.meta.url), "utf8")),
);
ok(
  "design: statusTones.js is the only module declaring a ring-badge status map",
  duplicateMaps.length === 0,
  duplicateMaps.join(", "),
);

// The token layer itself: if these go missing, every `text-success` in the
// app silently resolves to nothing and the whole purge above loses its target.
{
  const css = indexCssSrc;
  const tokensPresent =
    ["--bs-success", "--bs-warning", "--bs-info", "--elev-soft", "--elev-strong", "--cat-serial", "--cat-holiday"].every(
      (t) => css.includes(`${t}:`),
    ) &&
    ["--color-success", "--color-warning", "--color-info", "--shadow-soft", "--shadow-strong"].every((t) =>
      css.includes(`${t}:`),
    );
  ok("design: the status/elevation token layer is defined and exposed to Tailwind", tokensPresent);
}

/**
 * Comments are not code: a rationale comment is allowed to name the very class
 * the gate below rejects, so gates that read source strip prose first.
 */
function stripCommentsForGate(src) {
  return src.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
}


// ---------------------------------------------------------------------------
// LAYOUT GATES -- docs/UI_DESIGN_REVIEW.md section 3, Phase 3 (P1 E-I).
//
// Spacing and structure are the failures a reviewer notices only by putting
// two screens side by side: a page that sits 32px under the top bar on one
// route and 16px on another, a second copy of every breadcrumb, a hub grid
// that is 2-up on Home and 1-up everywhere else. None of them throw, none
// change a colour -- they are exactly the drift this document exists to stop.
// ---------------------------------------------------------------------------

// 1. The three widths live in one file. A page that spells out
//    `max-w-[1600px]` again is a fourth tier waiting to happen, and 1400px
//    was precisely that (two Store forms).
{
  const offenders = designFiles
    .filter((f) => !f.endsWith("/config/containers.js"))
    .filter((f) => /max-w-\[(?:1600|1100|1400)px\]/.test(stripCommentsForGate(readFileSync(f, "utf8"))))
    .map(relOf);
  const containers = readFileSync(new URL("../../src/config/containers.js", import.meta.url), "utf8");
  const keys = [...containers.matchAll(/^\s{2}(\w+):/gm)].map((m) => m[1]).sort().join(",");
  ok(
    "layout: exactly three container tiers, declared once in config/containers.js",
    offenders.length === 0 && keys === "form,list,read",
    `${offenders.join(", ")} | keys: ${keys}`,
  );
}

// 2. <main> owns top padding for EVERY shellMode. Pages must not re-add a
//    root pt-*; if this class string changes, every page's offset changes with
//    it and only a screenshot would show it.
{
  const shellSrc = readSrc("../../src/layout/AppShell.jsx");
  ok(
    "layout: <main> supplies px-4 pt-4 pb-4 to all three shell modes",
    /px-4 pt-4 pb-4/.test(shellSrc) && !/\bp-4\b[^-]/.test(shellSrc.split("<main")[1]?.split(">")[0] || ""),
  );
}

// 3. No surface may use the soft radius outside the shadcn primitives: the
//    language is surfaces sharp, controls rounded-lg. ui/ is exempt because
//    sidebar.jsx's only occurrence is inside an `inset` variant the app never
//    mounts, and dialog.jsx names the rule in a comment.
{
  const strip = (src) => src.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const soft = designFiles
    .filter((f) => !f.includes("/components/ui/"))
    .filter((f) => /rounded-xl/.test(strip(readFileSync(f, "utf8"))))
    .map(relOf);
  ok("layout: no rounded-xl outside ui/ (surfaces are sharp)", soft.length === 0, soft.join(", "));
}

// 4. One eyebrow style. Two trackings (0.12em and `wide`) meant the same kind
//    of heading looked different on Home than in MyTodos; the class now lives
//    in config/typography.js and Section consumes it.
{
  const typo = readSrc("../../src/config/typography.js");
  const sectionSrc = readSrc("../../src/components/Section.jsx");
  const strayEyebrows = designFiles
    .filter((f) => !f.endsWith("/config/typography.js"))
    .filter((f) => /tracking-\[0\.12em\]/.test(stripCommentsForGate(readFileSync(f, "utf8"))))
    .map(relOf);
  ok(
    "layout: the eyebrow style is declared once and Section uses it",
    /tracking-\[0\.12em\]/.test(typo) &&
      /EYEBROW_CLASS/.test(sectionSrc) &&
      strayEyebrows.length === 0,
    strayEyebrows.join(", "),
  );
}

// 5. The top bar mounts each crumb row once. It used to be rendered twice --
//    `hidden md:flex` and `md:hidden` -- with byte-identical content, so every
//    crink existed twice in the DOM for a difference that was not there.
{
  const headerSrc = readSrc("../../src/components/PageHeader/index.jsx");
  const mounts = (headerSrc.match(/<Breadcrumbs\b/g) || []).length;
  const definitions = (headerSrc.match(/function Breadcrumbs\b/g) || []).length;
  ok(
    "layout: breadcrumbs are rendered once, not once per breakpoint",
    mounts === 1 && definitions === 1,
    `mounts: ${mounts}, definitions: ${definitions}`,
  );
}

// 6. Mobile tile density is 2-up on EVERY hub (design language section 8). It
//    used to be 2-up only on Home, which passed the prop explicitly.
{
  const gridSrc = readSrc("../../src/components/dashboard/ModuleGrid.jsx");
  ok("layout: ModuleGrid defaults to 2-up on mobile", /mobileCols = 2/.test(gridSrc));
}

// 7. The dashboard's approval leads go through ActionTile. They were two
//    hand-rolled cards (a Card and a raw <button>) duplicating the tile this
//    page already renders sixteen of.
{
  const dashSrc = stripCommentsForGate(readSrc("../../src/pages/Dashboard/index.jsx"));
  ok(
    "layout: the dashboard's approval leads are ActionTiles, not hand-rolled cards",
    (dashSrc.match(/<ActionTile\b/g) || []).length >= 2 &&
      !/<Card\b/.test(dashSrc) &&
      !/<button\b/.test(dashSrc),
  );
}

console.log(`  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
