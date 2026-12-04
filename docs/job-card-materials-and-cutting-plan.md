# Workstation dashboard, job-card materials and cutting: implementation plan

Status: discussion plan; implementation and stock-accounting decisions are pending.

Decisions confirmed: unplanned material is transferred to work in progress before later consumption; Store reviews and submits transfers of assigned cut pieces. Assignment is not itself a stock movement.

Implementation progress: the job-card Materials tab can submit a single stock-item Material Transfer request to the work order's WIP warehouse, using `custom_store_job_card` for traceability; Store fulfills it through the existing indent queue. This is a regular transfer and does not update the work order's BOM manufacturing-transfer totals. It requires the `add_job_card_store_reference` migration and live-site validation. Native BOM manufacturing transfers, tracked-stock selection, receipt acknowledgement, offcut substitution and the cutting workflow remain outstanding.

Cutting eligibility: `add_cutting_eligibility` adds an Operation checkbox and a Job Card snapshot. New cards copy the current operation setting; authorized manufacturing managers can mark or unmark active existing cards through the job-card window. Existing cards are not automatically reclassified. This requires migration and does not yet create a cutting session or affect stock.

Draft planning: ERP UI owns `Cutting Plan` and its child/session/receipt DocTypes. It records a source serial, multiple eligible same-company job cards, and rectangular/circular assigned or offcut pieces with dimensions and counts. A marked job card opens a prefilled plan; plans are also reachable from Production. When available, the estimator uses the source serial's historical snapshot and current inventory valuation. Without a snapshot, it can use the current ERP UI Item pricing rule and entered source measurements; the plan explicitly states that the current rule was used. When inputs or pricing are unavailable, it reports that estimates are unavailable. Individual fit and quantity balance do not verify nesting. Saving the plan does not reserve stock, create Items or post stock; session time logs use separate actions. Migration and live-site validation remain necessary.

Plan entry prefills the session Company or the launching job card's Company, job card, work order and project. Selecting a source serial fills available source dimensions and weight after checking Serial No, Item and Warehouse read permissions. Job-card and piece rows show work order and project derived from their selected job card; server validation re-derives these links. Cutting row dialogs allow discarding an incomplete new row or restoring an edited row with Cancel.

Source request: a saved plan with a source serial and cutting warehouse can submit a standard Material Transfer request. Store's indent queue preselects its serial/batch, and an ERP UI Stock Entry hook checks the requested item, warehouses and tracking. After the submitted request is fully fulfilled and the serial is in the cutting warehouse, the operator can acknowledge receipt; this creates an immutable handover record with the user and time. Receipt is historical and does not reserve the serial or guarantee it remains in that warehouse. Cutting conversion/consumption are not implemented. Material Request workflows are explicitly rejected until integrated.

Migration: deploy both updated apps together before migrating a site that previously had the NL cutting-plan implementation. ERP UI's pre-model-sync patch changes the six standard DocTypes' module ownership in place, leaving document names and tables intact and rejecting unrelated ownership conflicts. The NL app keeps compatibility aliases for old endpoint paths, while its historical Plate Offcut workflow remains separate. Verify migration and existing records on a test copy before deploying.

Session work: a plan can start its selected eligible job cards through the existing native-validated action after verifying a fulfilled acknowledgement and the serial's current warehouse. The session records the exact logs it created; stop pauses only when all open logs match, without completing cards, and a separate recovery action closes the session only if its own logs were already closed. Actions are transactional and still depend on native scheduling, employee-overlap, material and approval checks. Stock conversion, output Item creation and transfer of pieces remain outstanding. New session DocTypes require migration and integration verification on a representative site.

## Goal and agreed workflow

Give operators a shared Production workstation dashboard for all operation types and a material request action directly in the job-card window, for BOM and unplanned materials. Cutting is a specialized workflow within that dashboard, where one source sheet can produce pieces for several job cards. Store fulfills requests; operators acknowledge receipt. A cut piece assigned to a job is a production piece; an unused reusable piece is an offcut, while scrap is separate.

Example: cut one sheet into four pieces for job card A, three for job card B, two reusable offcuts and scrap. Each destination can have its own work order and project. The cutting record retains the entire source-to-output history.

## Existing behavior and constraints

- `erpnext_ui/frontend/src/pages/Production/job-cards/JobCardPreviewModal/index.jsx` is the job-card window. The existing Store indent queue is `pages/Store/indents/index.jsx`; its native Material Request mapper maintains request-line fulfillment.
- Existing production views already expose job-card workstation assignments and reuse the job-card window across multiple entry points. Inspect native workstation assignment, job actions, scheduling and approvals before designing the shared view; reuse established behavior and preserve those entry points.
- `erpnext_ui/manufacturing.py` creates planned work orders with transfer against Work Order, and its transfer preparation explicitly rejects Job Card transfer mode. Job cards under the former mode may not have operation-level material rows. Do not assume material transferred at work-order start without verifying the deployed site and actual action.
- ERPNext's job-card Material Request mapper can retain job-card and job-card-item links when the native data and transfer configuration support them. Validate the deployed ERPNext version and native Stock Entry update and validation behavior, including partial transfers, before choosing the integration. Do not silently change existing work orders' transfer mode.
- In `addsol_nl_custom`, Plate Offcut currently creates individual rows as offcut stock via Repack and automatically issues a single remainder against one project. This is not the desired multiple-destination model; merely relabeling the current process would preserve wrong behavior.
- The cutting integration uses a source pricing snapshot where available, otherwise the current ERP UI pricing rule and supplied measurements; valuation uses the source serial's stock value. Physical weight is distinct from chargeable quantity. Circle and formula restrictions apply. Preserve snapshots and actual inventory valuation; do not assume all UOMs are kilograms.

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

## 3. Shared workstation dashboard

1. Add a Production workstation overview listing accessible workstations, their current work and eligible waiting job cards. Selecting a workstation opens its workspace, with job-card status, operation, work order, project, quantities and relevant instructions. Define how unassigned cards and workstation types are handled after inspecting the site's native configuration.
2. Let operators open a job card and use the established start, pause, resume and complete actions, time logs, quantity capture, sequence checks and approvals. Reuse existing server-side enforcement and action logic rather than introducing a separate state machine. Changes made from existing job-card or work-order views must be reflected in the workstation workspace.
3. Make the Materials section and Request Material action from section 1 available from every eligible job card in this workspace, as well as its existing window. Show Store issue and acknowledgement status consistently across entry points.
4. Display operation-specific tools only where configured and supported. Cutting supplies the shared multi-card session described below; do not assume welding, drilling or other operations can run multiple job cards together, and do not invent their special workflows without requirements. The ordinary single-card workflow remains usable at every supported workstation.
5. Enforce workstation and job-card access server-side and refresh current state before actions. Decide concurrency, multiple operators, capacity, reassignment and access rules from actual site behavior; make conflicts and failed actions visible. Do not allow a dashboard filter to become the sole authorization check.

## 4. Cutting eligibility and workstation workflow

1. Add an opt-in Cutting required flag on operations copied into newly generated job cards, subject to confirming the appropriate source master and preserving existing job-card snapshots. Provide permission-controlled editing for existing cards. Show unfinished eligible cards with work order, project, operation and status.
2. Provide the cutting workspace through the workstation dashboard and a cutting-job record; a discoverable cutting entry point may open that same workspace. Allow a cutting job to originate independently or from a job card and link multiple eligible cards, including cards from different work orders/projects when company and stock rules permit.
3. The operator requests one source sheet or supported item from Store; Store issues it to the appropriate production warehouse; the operator acknowledges receipt. Capture item, source warehouse, serial/batch, dimensions, actual measurement, company, cost and frozen UOM rule/valuation snapshot. Define a clear route for other stock forms only after validating their tracking and measurement rules.
4. Before starting, revalidate card status, permissions, required approvals and source receipt. Start only through supported job-card time-log behavior. Handle partial start failures explicitly: display individual outcomes and preserve which logs the cutting session started; do not leave a misleading all-started status. Prevent duplicate active sessions and concurrent allocation of the same source.

## 5. Cutting results and allocations

1. Capture every resulting piece: shape, dimensions, count, calculated per-piece chargeable quantity, estimated physical weight and value, plus required actual measurements. Use the frozen source snapshot and existing item-group/UOM rule; respect formula limitations and validate measurement overrides.
2. Allocate whole or partial counts of identical pieces to selected job cards; validate that destination job card, work order, project and company agree and that allocations do not exceed output. Permit multiple destinations per cutting job and multiple cutting jobs per destination.
3. Explicitly record reusable unassigned pieces as offcuts and scrap separately. Remaining quantity/weight does not determine offcut geometry. Validate physical and configured-UOM balances, tolerances, rounding and non-negative values; reject over-allocation and show unexplained differences for review.
4. Create or reuse compatible piece Items and create unique tracking records as appropriate. Preserve source, dimensions, allocation, snapshot and valuation at piece level. A single item code may represent identical dimensions, so allocation must identify actual tracked pieces, not only the shared item code.
5. Use an auditable stock conversion from source to all outputs, preserving total value including scrap and rounding. Determine transaction boundaries, retry/idempotency, permissions and cancellation behavior before implementation. Never retain the existing automatic single-project remainder issue for the new workflow.
6. Assigned pieces show assigned, transfer pending, transferred and consumed as separate states. Prepare manufacturing transfer when appropriate; Store reviews/submits under the agreed permission model. Return reusable unassigned pieces to Store with an actual stock movement where necessary. Prevent a piece being allocated or issued twice under concurrent actions.
7. Ending a cutting session stops only the time logs it started. Display individual stop failures and allow recovery. Do not complete every job card automatically: completion follows actual completed quantity, remaining work and approvals.

## 6. Schema, migration and permissions

- Design cutting header, source, output piece, destination allocation and session/job-card link records with durable native references, status history and audit trail. Choose a new DocType or a compatible extension only after assessing deployment and upgrade requirements; do not rely on a UI-only rename.
- Preserve historical Plate Offcut documents, existing stock entries, reports, item flags, serials, pricing snapshots, routes and cancellation semantics. Provide an explicit migration or read-only compatibility path; do not reinterpret historical remainder issues as new allocations. Provide a rollback/deployment plan across `erpnext_ui` and `addsol_nl_custom`.
- Enforce document-level permissions server-side for all source/destination records, warehouse and stock actions. Restrict cross-company links, unauthorized transfer/submit, direct edits to derived stock state, and stale or duplicate actions. Use transactions and locking where availability or posting could race.
- Update labels, navigation, translations and help. Gate customer-specific cutting features by installed app/capability; keep normal job-card material requests available according to permissions and site support.

## 7. Discovery and decisions before implementation

Verify on a representative target site and installed ERPNext version:

- Exact action and stock entries used for initial work-order transfer; behavior for work-order versus job-card transfer mode, missing operation assignments, unplanned items and partial quantities.
- The point at which source and cut pieces are consumed, how Manufacture and valuation entries interact with Repack, and the correct account/project cost attribution. Unplanned material goes to work in progress before later consumption. Avoid issuing the same material value twice.
- Whether a selected/assigned offcut reserves stock immediately; who can release it; what happens when it is no longer available. Store reviews and submits transfers of assigned cut pieces; confirm the review process for other manufacturing transfers.
- Which operation master owns the flag, how existing job cards may be marked, and whether cross-project cutting and cross-company allocation are allowed.
- Where receipt acknowledgement is required; which warehouses represent cutting and work in progress; handling of failed posting, cancellation after downstream use, and historical records.
- Whether automatic job-card start can satisfy all native sequencing and approval requirements; agree on explicit recovery for partial start or stop.
- How workstation assignments and types are maintained; whether cards may move between stations, how unassigned cards are handled, and how operator access, multiple operators, workstation capacity and concurrent work are governed. Determine which operations, if any, support multi-card sessions besides cutting.

## 8. Delivery and acceptance

1. Map current workflows and agree stock/accounting and schema decisions with sample transactions. Document supported ERPNext versions and migration.
2. Implement job-card material request, Store queue integration and status/history first, including BOM, unplanned and offcut selection. It must work independently of cutting and remain accessible from existing job-card entry points.
3. Implement the shared workstation overview and workspace, reusing ordinary job-card actions, approvals and materials; verify a non-cutting workstation end to end.
4. Implement cutting eligibility, workstation-specific tools, source request/receipt and multi-card session lifecycle.
5. Implement output calculations, allocation, item/tracking creation, stock conversion, destination transfers and offcut returns, preserving historical records.
6. Add end-to-end tests and site validation: workstation visibility and permissions, ordinary job actions and approvals, reassignment and concurrency; BOM and unplanned requests, partial fulfillment, work-order and job-card transfer modes, multiple cards/projects, repeated sizes and tracked pieces, direct-entry/formula UOM, circle dimensions, scrap, source/value balance, substitutions, returns, duplicate submissions, failed start/stop, cancellation and migration.
7. Verify the resulting Stock Ledger and General Ledger, request outstanding quantities and work-order/job-card progress on a representative ERPNext site. Run repository-required frontend build and relevant backend/frontend checks; document deployment order and manual verification.
