# Job-card materials and cutting: implementation plan

Status: discussion plan; implementation and stock-accounting decisions are pending.

## Goal and agreed workflow

Give operators a material request action directly in the job-card window, for BOM and unplanned materials, and a Production cutting dashboard where one source sheet can produce pieces for several job cards. Store fulfills requests; operators acknowledge receipt. A cut piece assigned to a job is a production piece; an unused reusable piece is an offcut, while scrap is separate.

Example: cut one sheet into four pieces for job card A, three for job card B, two reusable offcuts and scrap. Each destination can have its own work order and project. The cutting record retains the entire source-to-output history.

## Existing behavior and constraints

- `erpnext_ui/frontend/src/pages/Production/job-cards/JobCardPreviewModal/index.jsx` is the job-card window. The existing Store indent queue is `pages/Store/indents/index.jsx`; its native Material Request mapper maintains request-line fulfillment.
- `erpnext_ui/manufacturing.py` creates planned work orders with transfer against Work Order, and its transfer preparation explicitly rejects Job Card transfer mode. Job cards under the former mode may not have operation-level material rows. Do not assume material transferred at work-order start without verifying the deployed site and actual action.
- ERPNext's job-card Material Request mapper can retain job-card and job-card-item links when the native data and transfer configuration support them. Validate the deployed ERPNext version and native Stock Entry update and validation behavior, including partial transfers, before choosing the integration. Do not silently change existing work orders' transfer mode.
- In `addsol_nl_custom`, Plate Offcut currently creates individual rows as offcut stock via Repack and automatically issues a single remainder against one project. This is not the desired multiple-destination model; merely relabeling the current process would preserve wrong behavior.
- The cutting integration uses a source pricing snapshot, configured UOM formula or direct-entry measurement and source valuation. Physical weight is distinct from chargeable quantity. Circle and formula restrictions apply. Preserve snapshots and actual inventory valuation; do not assume all UOMs are kilograms.

## 1. Material requests from the job-card window

1. Add a Materials section and Request Material action to eligible job cards, independently of cutting. Show job-card, work-order and project context and existing transfers without double-counting. Distinguish a work-order-wide BOM requirement from a requirement genuinely assigned to this operation.
2. Allow selection of outstanding BOM material and additional quantities, and selection of unplanned stock items outside the BOM. Capture requested quantity and UOM, needed-by date, reason, source and destination warehouses where required. Display quantities already requested, issued and outstanding; permit partial fulfillment and explain additional requests.
3. Offer available offcuts with material identity, dimensions, warehouse and serial/batch. A request may identify a desired piece; assignment alone is not a stock transfer. Substitution must identify the original BOM material, while an unplanned offcut remains an additional item.
4. Create a permission-checked Material Request using native links where supported. Preserve job card, work order and project context for both transfer modes; add explicit schema only where the native model cannot represent it. Requests must be visible in the existing Store queue. Do not substitute generic project text for a durable link.
5. Show request, Store issue, receipt acknowledgement and consumption history on the job card. An acknowledgement records handover; it is not itself a stock posting. Handle partially fulfilled, cancelled and returned quantities and surface failures.

## 2. Store fulfillment and stock accounting

1. Extend the Store queue to display production context, BOM versus unplanned purpose, requested and outstanding quantities, and any requested piece. Store selects actual item, source warehouse, quantity and serial/batch, and can issue partially.
2. Use ERPNext's supported manufacturing transfer mapping and links where valid. Verify that the same submitted Stock Entry updates both request fulfillment and the intended work-order/job-card quantities; test exact behavior for work-order transfer mode and for unplanned items. Never mark a request fulfilled based on assignment or acknowledgement alone.
3. For offcut substitution validate source material compatibility, dimensions, permissions, UOM conversion and availability; record both original and actual item. Verify native alternative-item configuration, stock and manufacturing accounting, including how the original requirement is reduced. Do not automatically create an alternative relationship or bypass ERPNext validation without an approved design.
4. Record stock movement, acknowledgement, consumption and return as distinct events. Reconcile actual consumption with the site's Manufacture/consumption entries. Returns and cancellations must reverse the correct links and respect downstream use.

## 3. Cutting eligibility and dashboard

1. Add an opt-in Cutting required flag on operations copied into newly generated job cards, subject to confirming the appropriate source master and preserving existing job-card snapshots. Provide permission-controlled editing for existing cards. Show unfinished eligible cards with work order, project, operation and status.
2. Add a Production Cutting dashboard and a cutting-job record. Allow a cutting job to originate independently or from a job card and link multiple eligible cards, including cards from different work orders/projects when company and stock rules permit.
3. The operator requests one source sheet or supported item from Store; Store issues it to the appropriate production warehouse; the operator acknowledges receipt. Capture item, source warehouse, serial/batch, dimensions, actual measurement, company, cost and frozen UOM rule/valuation snapshot. Define a clear route for other stock forms only after validating their tracking and measurement rules.
4. Before starting, revalidate card status, permissions, required approvals and source receipt. Start only through supported job-card time-log behavior. Handle partial start failures explicitly: display individual outcomes and preserve which logs the cutting session started; do not leave a misleading all-started status. Prevent duplicate active sessions and concurrent allocation of the same source.

## 4. Cutting results and allocations

1. Capture every resulting piece: shape, dimensions, count, calculated per-piece chargeable quantity, estimated physical weight and value, plus required actual measurements. Use the frozen source snapshot and existing item-group/UOM rule; respect formula limitations and validate measurement overrides.
2. Allocate whole or partial counts of identical pieces to selected job cards; validate that destination job card, work order, project and company agree and that allocations do not exceed output. Permit multiple destinations per cutting job and multiple cutting jobs per destination.
3. Explicitly record reusable unassigned pieces as offcuts and scrap separately. Remaining quantity/weight does not determine offcut geometry. Validate physical and configured-UOM balances, tolerances, rounding and non-negative values; reject over-allocation and show unexplained differences for review.
4. Create or reuse compatible piece Items and create unique tracking records as appropriate. Preserve source, dimensions, allocation, snapshot and valuation at piece level. A single item code may represent identical dimensions, so allocation must identify actual tracked pieces, not only the shared item code.
5. Use an auditable stock conversion from source to all outputs, preserving total value including scrap and rounding. Determine transaction boundaries, retry/idempotency, permissions and cancellation behavior before implementation. Never retain the existing automatic single-project remainder issue for the new workflow.
6. Assigned pieces show assigned, transfer pending, transferred and consumed as separate states. Prepare manufacturing transfer when appropriate; Store reviews/submits under the agreed permission model. Return reusable unassigned pieces to Store with an actual stock movement where necessary. Prevent a piece being allocated or issued twice under concurrent actions.
7. Ending a cutting session stops only the time logs it started. Display individual stop failures and allow recovery. Do not complete every job card automatically: completion follows actual completed quantity, remaining work and approvals.

## 5. Schema, migration and permissions

- Design cutting header, source, output piece, destination allocation and session/job-card link records with durable native references, status history and audit trail. Choose a new DocType or a compatible extension only after assessing deployment and upgrade requirements; do not rely on a UI-only rename.
- Preserve historical Plate Offcut documents, existing stock entries, reports, item flags, serials, pricing snapshots, routes and cancellation semantics. Provide an explicit migration or read-only compatibility path; do not reinterpret historical remainder issues as new allocations. Provide a rollback/deployment plan across `erpnext_ui` and `addsol_nl_custom`.
- Enforce document-level permissions server-side for all source/destination records, warehouse and stock actions. Restrict cross-company links, unauthorized transfer/submit, direct edits to derived stock state, and stale or duplicate actions. Use transactions and locking where availability or posting could race.
- Update labels, navigation, translations and help. Gate customer-specific cutting features by installed app/capability; keep normal job-card material requests available according to permissions and site support.

## 6. Discovery and decisions before implementation

Verify on a representative target site and installed ERPNext version:

- Exact action and stock entries used for initial work-order transfer; behavior for work-order versus job-card transfer mode, missing operation assignments, unplanned items and partial quantities.
- The point at which source and cut pieces are consumed, how Manufacture and valuation entries interact with Repack, and the correct account/project cost attribution. Avoid issuing the same material value twice.
- Whether a selected/assigned offcut reserves stock immediately; who can release it; what happens when it is no longer available. Whether Store review and submission are mandatory for manufacturing transfers.
- Which operation master owns the flag, how existing job cards may be marked, and whether cross-project cutting and cross-company allocation are allowed.
- Where receipt acknowledgement is required; which warehouses represent cutting and work in progress; handling of failed posting, cancellation after downstream use, and historical records.
- Whether automatic job-card start can satisfy all native sequencing and approval requirements; agree on explicit recovery for partial start or stop.

## 7. Delivery and acceptance

1. Map current workflows and agree stock/accounting and schema decisions with sample transactions. Document supported ERPNext versions and migration.
2. Implement job-card material request, Store queue integration and status/history first, including BOM, unplanned and offcut selection. It must work independently of the cutting dashboard.
3. Implement cutting eligibility, dashboard, source request/receipt and multi-card session lifecycle.
4. Implement output calculations, allocation, item/tracking creation, stock conversion, destination transfers and offcut returns, preserving historical records.
5. Add end-to-end tests and site validation: BOM and unplanned requests, partial fulfillment, work-order and job-card transfer modes, multiple cards/projects, repeated sizes and tracked pieces, direct-entry/formula UOM, circle dimensions, scrap, source/value balance, substitutions, returns, concurrency, duplicate submissions, permissions, failed start/stop, cancellation and migration.
6. Verify the resulting Stock Ledger and General Ledger, request outstanding quantities and work-order/job-card progress on a representative ERPNext site. Run repository-required frontend build and relevant backend/frontend checks; document deployment order and manual verification.
