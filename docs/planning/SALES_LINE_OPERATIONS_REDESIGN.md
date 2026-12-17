# Sales line operation planning and reusable approval rules

Status: implementation in progress. Sales line selection, reusable rule snapshots,
production reference display and line-scoped report grouping are implemented.
Live-site migration and end-to-end verification remain outstanding. Rule
differences require an explicit, current review before Work Order submission.
Existing legacy rules remain in force and are not automatically converted.

## Review and remaining work

Work through these items one at a time, reviewing each change and its verification before the next:

1. **Sales Order line integrity — implemented.** Prevent clearing a line from a plan that already has one; allow unlinked legacy plans to remain editable and validate any newly chosen line against its order.
2. **Planned versus production approvals — implemented.** A planner can explicitly replace a draft Work Order operation's requirements with its planned rule; the change must be confirmed and saved.
3. **Unmatched operation heads — implemented.** Missing, unplanned and repeated head mappings require a current Work Order review; the review signature changes when the compared work changes.
4. **Work Order comparison — implemented for available data.** Show tentative and Work Order dates, planned resources and actual workstations, with Operation-master head fallback. Other actual resources are not represented on the Work Order operation and are not inferred.
5. **Rule selection and defaults — implemented.** An explicit BOM rule choice, including clearing it, prevents defaults being silently restored. Existing legacy requirements remain visible and enforced until deliberately replaced.
6. **Migration and end-to-end verification — partially implemented.** Desk offers a permission-checked audited action for linking a legacy schedule to a selected line; explicitly linked Material Request lines flow to production. Existing legacy approval rules remain unchanged for review. Live Frappe migration, historical-data review and browser verification remain outstanding.

## Goal

Plan tentative operations against a specific Sales Order Item, independently of a Work Order. Show that plan when production is prepared, so the planner can compare the intended work with the operations that will actually be performed. Configure approval rules once and select them per operation instead of configuring them repeatedly on BOMs and Work Orders.

Previously, an Operation Schedule Plan identified a Sales Order but not its item row and used an informational CHP checkbox. The schedule now selects a reusable approval rule per head; existing legacy CHP values are not automatically converted into approval rules.

## Planned next step: start production from an operation plan

Implementation status: submitted schedules can start planning with the exact sales line; the selected schedule and operation source are retained on the Production Plan item and Work Order. The combined action submits the plan and creates a draft Work Order when the user can submit without a workflow. A failure after submission leaves the plan available for the existing Work Order creation action. Choosing Operation Plan uses its order and hold points only when each scheduled head matches exactly one operation already provided by the BOM (including its duration and workstation); missing or ambiguous matches stop Work Order creation. Choosing BOM retains BOM operations and uses the schedule for comparison. Selecting or configuring an Operation outside the BOM is not yet supported. Live ERPNext and stock-accounting verification remains necessary.

Status: design agreed; not yet implemented. Preserve the existing implementation and its migration requirements while adding this flow.

### Entry and selection

- Provide **Start Production Planning** on a submitted Operation Schedule Plan and an operation-plan picker at the start of the project production workspace. A direct link preselects the originating plan; the picker supports starting from the production workspace.
- Show the plan number, production item code and name, Sales Order number and exact line, ordered and outstanding quantities with UOM, and planned dates. Support searching by plan, item and Sales Order. Distinguish repeated item codes by Sales Order line, not item code alone.
- Show only plans the user may read and identify plans that are cancelled, lack a valid Sales Order line, or have no outstanding quantity. Explain why an unavailable plan cannot be selected. New saves allow only one active draft or submitted plan per exact Sales Order line; cancelled plans can be replaced. Existing duplicates require review, and production planning continues to require an explicit selection until they are resolved.
- Prefill the project, company, exact Sales Order line and item from the selected plan. Suggest the current outstanding quantity in stock UOM and permit a smaller production quantity. Revalidate permissions, document status and remaining quantity on the server immediately before creation. Show existing Production Plans and Work Orders for the line to help avoid duplicate planning.

### One planning workflow

1. **Item and quantity:** select the operation plan and confirm the production quantity. Carry the source identifiers through reloads and draft resumption without relying solely on client-side state.
2. **BOM and operations:** in BOM-based mode require an eligible submitted BOM for the selected item and company. If both the plan and BOM provide operations, explicitly choose **Operation Plan** (default) or **BOM**, with a comparison of sequence and Hold Points. If only one provides operations, identify the chosen source. If neither does, allow draft Work Order operation entry.
3. **Schedule and warehouses:** collect the planned start and required warehouses once, using valid company defaults where available. Show tentative plan dates and resource assignments beside the operations prepared for production.
4. **Review and create:** show the production item, source line, quantity, materials, selected operation source and Hold Points in one review. Save a draft and resume it later; preserve ERPNext workflow transitions and permissions. Create the linked Production Plan and draft Work Order as a coordinated operation with idempotent retries; report partial success and offer a safe resume path if an existing document was saved before a later failure.

### Mapping and execution constraints

- Operation Schedule Plan rows currently contain **Operation Heads**, not necessarily ERPNext Operations. Before offering plan-derived operations, resolve each head to a concrete Operation using an explicit, validated one-to-one mapping. Show missing or ambiguous mappings for resolution; do not silently collapse repeated operations or substitute guessed matches.
- Define how planned sequence, Hold Points and resources map to actual Work Order operation rows. Snapshot the selected source, operation plan identity and applied rule requirements on the production documents so later plan or catalogue edits cannot change work already underway. Do not rewrite submitted Work Orders or existing Job Cards.
- In direct mode, retain the existing configured placeholder-BOM flow and its safeguards. That mode still needs live validation of stock, accounting, cancellation and production execution before operational rollout.
- Server-side creation must validate source relationships, permissions, quantity and BOM eligibility again, handle concurrent requests and retries, and never silently fall back to a different operation source. Only one active draft or submitted Production Plan may reference a given Sales Order line, including when that plan covers a partial quantity; cancelled plans can be replaced. A missing plan or inaccessible line should have a clear recovery path.

### Verification

Exercise both entry points and planning modes; duplicate item codes on separate lines; multiple plans per line; partial quantities and simultaneous requests; cancelled or changed sources; absent or ambiguous operation mappings; both operation-source choices; permission failures; saved drafts and interrupted creation. Verify the combined screen at mobile, tablet and desktop widths and run live Frappe migration and end-to-end production checks before rollout.

## Phase 1: discovery and model decisions

- Inventory plans, sales line references, operation-head mappings, approval configurations and approval history. Identify incomplete or ambiguous links.
- A sales line has at most one active draft or submitted plan; cancellation allows replacement. Existing duplicate plans must be reviewed rather than silently changed.
- Define matching and comparison for repeated heads, partial quantities and multiple Work Orders per line. Do not assume a head uniquely identifies a production operation until the data confirms it.
- Define how a sales line is resolved from Production Plans and Work Orders, including direct, BOM-based, material-request and legacy paths. Never infer a line from item code alone.
- Specify rule conflict resolution, permissions, snapshot timing and treatment of changed or cancelled source documents.

## Phase 2: reusable approval rules

- Introduce an administrator-managed rule catalogue with a name, approval point, authorized role and evidence requirement. Keep configuration simple and support inactive rules without invalidating historical references.
- Preserve a snapshot of the applied requirements on execution records and retain approval decisions, timestamps, users and evidence.
- Validate rule selection and approval authorization server-side. Define how existing multi-rule or other non-equivalent configurations are represented before migrating them; do not discard requirements to fit a simplified model.

## Phase 3: simplify operation forms

- Replace on-the-fly configuration in Routing, BOM and draft Work Order operation workflows with an optional reusable rule selector per operation. Show the rule details read-only.
- Carry selections forward from Routing to BOM to Work Order. Preserve operation-row identity, including repeated operation names.
- Apply consistent behavior in React and Desk, while enforcing it on the server. Existing submitted records and audit history must remain readable.

## Phase 4: plan by Sales Order line

- Add a Sales Order Item reference to the schedule plan and validate that it belongs to the chosen order and matches the project and company. Display item, quantity, UOM and delivery date for context.
- Redesign the form for routing-derived and manual planned operations, dates, resources and an optional approval rule for each operation. Preserve the existing hold-point meaning during transition.
- Make routing replacement and any removed schedule rows or resource assignments explicit. Keep plan-level and operation-level resource validation.
- Define plan version and status selection according to phase 1; support historical records without silently assigning a guessed line.

## Phase 5: production planning and comparison

- Resolve and display the applicable plan when a line is selected in both direct and BOM-based production planning. Provide a link to the full plan and clear states for no plan, inaccessible plan and unresolved source line.
- At the Work Order stage compare tentative and production operations, dates, resources and rules. Identify unmatched and ambiguous rows explicitly.
- If planned and BOM-derived rules differ, show both and require an explicit resolution before Work Order submission. Define the behavior for a deliberately blank rule as part of that resolution.
- Treat tentative information as a reference; do not silently overwrite production operations, dates or resource assignments.

## Phase 6: execution and reports

- Apply the chosen rule to the corresponding Job Card operation, enforce its approval point and retain an auditable decision and evidence. Snapshot rule requirements so later catalogue edits do not change work already underway.
- Revise planned-versus-actual reporting to use the resolved sales line and head before project aggregation. Distinguish tentative schedule dates, Work Order planned dates and Job Card actuals. Avoid duplicating plan measures when one line has multiple Work Orders.
- Clearly report records that cannot be matched rather than attributing them to another line.

## Phase 7: migration and verification

- Preview migration: backfill a sales line only where the source is unambiguous and convert existing approval configurations only where semantics are preserved. Provide a review list for all other cases.
- `erpnext_ui.operation_planning.preview_legacy_schedule_lines` provides a read-only, System Manager-only inventory of unlinked schedules and their Sales Order rows. It does not backfill or infer a choice.
- A System Manager can link a reviewed legacy plan to an exact Sales Order line through Desk. The server validates the order, project, company and any existing Work Order reference and records the change in the timeline.
- `erpnext_ui.operation_planning.preview_legacy_approval_rules` lists detailed legacy rules, including approved Job Card rules, for review. No historical approval is rewritten.
- Preserve submitted Work Orders, existing approvals and audit history. Make rollout and rollback procedures explicit, including compatibility during deployment.
- Test duplicate item codes on separate lines, repeated heads, partial quantities, split Work Orders, rule conflicts, missing and inactive rules, approvals, evidence, permissions, amendments, cancellations and legacy data.
- Verify React and Desk workflows; check mobile, tablet and desktop layouts. Run relevant backend tests and the repository-required frontend build and checks.

## Acceptance criteria

1. A planner can create a tentative plan for a specific Sales Order line using routing or manual operations, without a Work Order.
2. A user selects a reusable approval rule per operation rather than configuring its details on the transaction.
3. Production can see the correct line's plan and resolve differing planned and production rules before submitting the Work Order.
4. Job Card approval enforcement and history reflect the applied rule snapshot.
5. Reports do not attribute one sales line's plan to another, and ambiguous legacy data is surfaced for review.
