# Manufacturing planning modes: implementation plan

Status: direct-plan creation is implemented with a company-scoped settings DocType and generated placeholder BOM. No site migration or live end-to-end stock and accounting verification has been performed. Direct-mode material consumption, valuation, cancellation and production execution require validation before operational rollout.

The creation endpoint in `erpnext_ui/direct_planning.py` checks the placeholder after insert and submit and fails the request if ERPNext changes its rate or manufacturing inclusion. The request uses an idempotency record. These checks do not prove correct stock or accounting behavior.

## Compatibility investigation

The locally available ERPNext source rejects a BOM without raw-material rows: `BOM.validate()` invokes `validate_materials()`, which throws `Raw Materials cannot be blank.` A system-generated empty BOM is therefore not a supported implementation in this version. No live-site transaction or valuation test has been performed.

The native Work Order controller conditionally validates `bom_no`, but its BOM-fetch method clears and repopulates operations and required items. The app's existing Production Plan preparation explicitly requires a submitted BOM, and its order generation calls the native plan mapper. The stock-entry mapper also initializes manufacture entries from the work-order BOM. These observations do not establish that a BOM-free work order, production plan, material consumption or finished-goods valuation is supported end to end.

The agreed direction is to generate a BOM using a company-configured, clearly identified non-stock placeholder item with zero rate and an optional routing. This approach remains subject to end-to-end verification; it must not introduce a stock issue, purchase demand or fictitious cost.

### Source investigation: ERPNext 15.121.3

This investigation read the local `devoltrans/bench/apps/erpnext` checkout and this app's source. It did not run site transactions: no configured site was found in that bench. The checkout can also contain local modifications, so the deployment's exact version and customizations must be verified before implementation.

| Area | Evidence and implication |
| --- | --- |
| BOM | `manufacturing/doctype/bom/bom.py`: `validate_materials()` throws when the items table is empty. An empty default BOM cannot be submitted through the standard controller. |
| Production Plan | `production_plan_item.json` marks `bom_no` required. `production_plan.py:add_items()` skips rows without a BOM, and `validate_data()` requires one, although `validate()` itself does not call that method in the inspected source. App-level `prepare_plan()` also requires a BOM. Generate a valid BOM before preparing the direct-mode plan and map the selected source row explicitly; do not infer full support from `validate()` alone. |
| Work Order | `work_order.json` marks `bom_no` required even though the controller validates its value only when present. `set_required_items()` depends on BOM data; the native plan mapper calls `set_work_order_operations()` and `set_required_items()`, and inserts using temporary ignore flags. The app clears those flags and saves; the generated BOM is intended to satisfy the standard mandatory link. |
| Operations | `set_work_order_operations()` clears the operations table before loading from the BOM; it returns with an empty table when no BOM exists. Work-order `validate()` validates manually supplied operations and sequence, but this alone does not prove the whole release and job-card lifecycle works without a BOM. The app's release method schedules cards from work-order operations; an order with no operations cannot be released through it. Test custom approval and cutting behavior as well. |
| Store issue | The job-card request stores custom job-card/work-order references. The current Store screen invokes ERPNext's Material Request to Stock Entry mapper. The native mapper derives `Material Transfer for Manufacture` from the standard `job_card` field; a custom reference alone does not establish that purpose or the native `work_order` link. Verify the actual mapped payload and hooks on the target site. ERPNext's available-material query specifically filters submitted **Material Transfer for Manufacture** entries by the native `work_order` field, so a generic transfer to WIP with only custom references must not be assumed to feed manufacturing consumption. |
| Manufacturing stock entries | The native work-order stock-entry mapper sets `from_bom`; `Stock Entry.get_items()` only auto-populates production material and finished-good rows inside its BOM branch. Verify whether the normal mapper can populate actual transferred materials and the finished item for the generated BOM; add narrowly scoped mapping only where necessary. `from_bom` also affects `fg_completed_qty`; turning it off can reset that quantity and affect work-order progress. |
| Valuation | The inspected controller calculates manufactured cost from outgoing stock-entry rows, or, with the relevant Manufacturing Settings, submitted consumption entries. Depending on settings it may fall back to BOM-derived cost; separate consumption-entry costing also restricts a work order to one Manufacture entry. These are site-wide Manufacturing Settings, not company-level mode switches. Partial production, zero cost, multiple companies, cancellation and accounting postings need explicit testing. |
| Validation | With separate material consumption disabled, a Manufacture entry requires at least one source-material row. Component-per-BOM validation and transfer limits can also apply. Bypassing any of these validations without a verified equivalent risks incorrect stock or costs. |

### Verification of the agreed generated-BOM design

Test on a disposable site using the deployed ERPNext version before enabling the mode. The local source indicates that a positive-quantity non-stock BOM item may pass material validation and that some BOM queries exclude non-stock items, but that is not proof of end-to-end behavior.

1. Create and submit a generated BOM containing the configured non-stock item at zero rate and, when configured, the selected routing. Verify BOM validation, company currency, planned quantity and how ERPNext recalculates the non-stock rate.
2. Prepare and submit a production plan; create a work order and verify routing operations, editing before release, job cards, approvals and cutting.
3. Check that the placeholder never creates a purchase or transfer request, a stock movement, a misleading operational requirement or a nonzero planned cost. Some BOM queries include non-stock items, so explicitly filter or label it in direct-mode UI and requests where required; do not hide it from authorized BOM audit views.
4. Test native work-order-linked Store transfers and actual consumption, including partial issues, serial/batch items, returns and reference propagation. A custom reference alone does not prove the native work-order link exists.
5. Verify finished-goods valuation, stock ledger and accounting entries, separate consumption settings, multiple companies sharing site-wide settings, partial completions, operation costs and reversals. If the placeholder or stock workflow cannot meet these conditions, do not enable the feature until a supported solution is agreed.

## Goal

Support companies, such as fabricators, that plan production without maintaining a material BOM. They should plan finished goods, define operations on the work order, request materials as needs arise, and track actual issues and consumption. Other companies retain the existing BOM-based process.

ERPNext requires a BOM internally. Direct planning will generate a clearly identified system BOM using a configured non-stock placeholder; it represents no physical material or purchase requirement. Actual production materials and their costs must remain separately traceable.

## Current behavior

- `erpnext_ui/manufacturing.py:prepare_plan` requires an active submitted BOM for each production item, supports one BOM per plan, and calculates material requirements from the BOM. Its Manufacture Material Request path can skip items that do not have a BOM.
- `make_orders` creates draft work orders through the native Production Plan method, sets warehouses and currently configures transfer against the work order. Existing order release creates job cards separately from submission.
- Job-card material requests, Store issue, cutting, and project document views already exist. Store-side project item selection can derive materials from project BOMs; direct planning needs a manual item selection path.
- A job-card start guard currently checks work-order material transfer when required items exist. Direct requests must not be treated as proof that stock has been issued or received.

## 1. Company configuration

Add **Manufacturing Planning Mode**, configured per company:

| Mode | Behavior |
| --- | --- |
| **BOM-based** | Existing flow: select a maintained BOM; use its materials and operations. |
| **Direct planning** | Plan the finished item without a maintained BOM; define operations on the work order and request materials as needed. |

- Default existing and newly configured companies to BOM-based for compatibility. An administrator with the appropriate settings and company permissions changes the mode.
- Store the mode in a separate company-scoped settings DocType, with one record per company. Validate it on the server and expose it to the planning UI without requiring ordinary planners to edit settings. A missing settings record defaults to BOM-based behavior.
- Snapshot the mode and relevant defaults on newly created production records. A later settings change affects new plans only, not existing plans, work orders, job cards, or material requests.
- Direct-mode configuration selects an enabled, non-stock placeholder item and its compatible UOM, with a zero rate, plus an optional default ERPNext Routing and any additional fields proven mandatory by the target version. Validate the configuration and routing before it can be used; show a clear setup error if incomplete or invalid.
- Company comes from the project and its currency from the company. Optional warehouse defaults remain subject to permissions and company validation. Users enter the production quantity for each plan; it is not a company default.
- Restrict access and changes to settings and validate that the placeholder cannot become a real stock/purchase demand or acquire a nonzero rate. Snapshot relevant configuration for each created plan.

## 2. Production planning

1. Open a new production plan from a project. Resolve its company and planning mode on the server.
2. In direct mode, choose the finished product from the project context, such as an eligible sales-order line or Manufacture Material Request line, or another permitted product if supported by the existing flow. Show item code, name, description, quantity and date.
3. Enter the finished-product planned quantity, date and required warehouses. Pre-fill company from the project and derive currency from that company. Preserve sales-order or request line references and validate outstanding quantities and units.
4. Do not require the planner to select or enter a BOM. Use the configured placeholder and routing to generate the BOM as part of the saved planning flow. Explain that actual materials will be requested separately; do not present the placeholder or an empty calculated requirement list as the real material requirement.
5. Save the draft plan, review it and submit using the existing approval and permission flow. Create draft work orders from the submitted plan as today.
6. In BOM-based mode retain the existing selection, calculations, validation and screens. Continue to support existing draft and submitted plans in their original mode.

The current one-BOM-per-plan constraint must be reviewed for direct mode. Initial implementation may retain one finished item per plan; multi-item support must not be implied until mapping, generated BOMs and work-order generation are tested.

## 3. System-generated BOM and native compatibility

Before implementation, verify the placeholder BOM, routing, work-order mapping and actual-cost flow on the target ERPNext version, as described above.

- Generate the BOM server-side for the selected finished item and project company, using the configured non-stock placeholder item, UOM and zero rate, and the optional routing. Mark it as system-generated and record its direct-planning source and configuration. Derive currency from company and never automatically set it as the item's default BOM.
- The user-entered **planned finished quantity** belongs on the Production Plan. The BOM output quantity and positive placeholder row quantity are separate ERPNext calculation bases, not the production quantity itself. Determine and document a consistent valid basis during the compatibility test; ensure mapping cannot multiply or change the user's requested production quantity. Do not ask the user to fill a fake raw-material quantity.
- Select the creation lifecycle point based on testing; do not persist a BOM merely for preview. Create the BOM and save the plan transactionally, with rollback or cleanup on failure and idempotent concurrent retries.
- Scope the generated BOM to the plan or production item unless reuse is proven safe across projects, routing changes, costing and cancellation. Never silently reuse a maintained or incompatible BOM. Define behavior when settings change and for cancellation and amendment.
- Respect create/submit permissions and approval workflows without silently elevating permissions. Show the generated BOM to authorized users with an explanation that the placeholder is not a real material requirement.
- Verify that ERPNext does not replace the zero rate during recalculation and that the placeholder does not trigger purchasing, transfer, stock consumption or misleading costs. If these checks fail, do not enable direct mode until a safe approach is found.

## 4. Work-order operations and job cards

In direct mode the work order is the user's source of operations:

1. Provide an operations section with operation, sequence, workstation, expected time and any fields required by native validation. Allow add, edit, remove and reorder before release, subject to document status and permissions.
2. Populate operations from the configured optional routing through the generated BOM; the user can adjust the work-order operations for the job before release. An empty operation list must have a clear outcome: no job cards, if the native flow supports this; do not invent an operation.
3. Save and submit the work order under the existing workflow. On **Release**, ask for confirmation and create job cards from the work-order operations, not by asking the user to enter the same operations on a BOM.
4. Preserve operation sequence, workstation assignment, job-card approval and cutting eligibility. Make release idempotent and prevent duplicates on retries or simultaneous actions. Define what happens when existing cards or partial failures are encountered.
5. After release, restrict or explicitly reconcile operation changes with existing job cards; never silently delete or rewrite started or submitted cards. Test cancellation and amendment using the native lifecycle.

Validate the native implementation of job-card creation before choosing the exact mapping and event hooks. If native code overwrites work-order operations from the BOM, preserve supported semantics or revisit the approach before coding.

## 5. Material requests, Store issue and consumption

- Allow users to request items manually for **Purchase** or **Material Transfer**, independent of BOM material rows. Show code, description, quantity, UOM, required date and relevant source/destination warehouse.
- Carry project and, when known, work-order and job-card references using supported existing fields and item-level links. Validate that each referenced document belongs to the same project/company and that the user can access it. Retain references through purchase order, receipt and stock movement where supported; verify mappings instead of assuming propagation.
- Purchase follows the purchase request, purchase order and receipt flow. Requesting or receiving stock is not the same as consuming it for production.
- For transfers, the operator requests, Store reviews and issues, and the recipient acknowledges where the existing flow supports acknowledgement. Transfer material to WIP first; record consumption separately using a supported ERPNext stock entry.
- Show requested, issued/received and consumed quantities separately, including partial fulfillment, UOM conversion, serial/batch tracking, cancellations and returns. Prevent duplicate issue or consumption and make over-request/over-consumption behavior explicit.
- Support BOM substitutes and cutting pieces through the existing approved workflows, maintaining traceability and Store review. Do not classify every direct-mode item as a BOM substitute.
- Update project and job-card views so manual requests are visible even when no BOM-derived item list exists. Revisit the job-card start guard for direct mode based on actual transfer/acknowledgement, without blocking a job merely because it has no planned BOM materials.

## 6. Costs and finished production

- Investigate and document native handling of unplanned materials, stock valuation, work-in-progress and finished goods in the installed ERPNext version. Verify posting and reversal with an accountant or manufacturing owner before rollout.
- Show BOM-derived planned material and cost values as **not planned**, not zero or complete. Show actual issued/consumed values only when supported by the underlying transactions and permissions.
- Do not finalize manufacturing or claim accurate finished-goods valuation until the supported consumption and valuation path has passed end-to-end verification. Handle returns, scrap and cutting outputs consistently with stock accounting.

## 7. UX and access

- Keep the mode selection in company settings, with a concise description of each mode and the effect on future plans. Show the mode on the plan and work order where it explains the available actions.
- In direct mode focus on finished goods, operations and material requests; in BOM-based mode keep the established workflow. Avoid duplicate data entry, nested scrolling, and unnecessary fields. Support mobile, tablet and desktop layouts and accessible dialogs.
- Apply server-side permission checks to settings, projects, finished items, BOMs, plans, work orders, operations, job cards, requests and warehouses. Do not expose records from another company or project through convenience selectors.
- Reports and project dashboard links should distinguish generated BOMs, actual requests and work-order operations without requiring users to have permission to view counts or documents they cannot access.

## 8. Implementation sequence

1. **Compatibility spike:** Test the exact ERPNext version's BOM validation, plan/work-order mapping, operations and job cards, actual consumption, stock valuation, cancellation and permissions. Record results and resolve any unsupported path.
2. **Configuration and mode snapshot:** Add company setting, defaults, access controls and migration with BOM-based defaults; establish behavior for existing documents.
3. **Direct planning and generated BOM:** Implement product/source selection, validated creation, idempotency, mode-specific plan UI and standard plan lifecycle.
4. **Work-order operations and release:** Add work-order operation entry/template and verified native job-card creation. Preserve the existing BOM-based flow.
5. **Requests and execution:** Extend manual purchase/transfer requests, references, Store fulfillment, WIP receipt, consumption and relevant project/job-card views.
6. **Costs and reporting:** Complete verified actual costing and statuses; connect cutting and substitute flows where applicable.
7. **Pilot and rollout:** Test with a representative fabricator and accounting data, migrate settings, train users and enable direct mode company by company. Do not change existing in-flight plans.

## 9. Acceptance and test coverage

- Two companies can use different modes on the same site. Existing plans and BOM-based behavior remain unchanged after migration or a setting change.
- A direct-mode planner can create a plan from an eligible finished item without manually selecting a BOM, create a work order, add operations, release it and obtain exactly one correct set of job cards.
- Purchase and transfer requests preserve valid project/work-order/job-card references and show partial progress accurately. Store issues to WIP; consumption and valuation follow verified native stock accounting.
- Test missing permissions, cross-company links, no routing, configured routing and edited operations, duplicate clicks/concurrent requests, failed saves, partial release, cancellation/amendment, serial/batch and UOM conversion, returns, cutting pieces, and submitted-document restrictions.
- Verify financial postings and reversals on a real ERPNext test site, alongside focused backend tests, frontend tests, build and responsive checks. Document any version-specific limitations before rollout.

## Decisions to confirm during discovery

- Whether the configured non-stock, zero-rate placeholder and routing pass ERPNext validation without creating material demand or affecting actual costing and valuation.
- Which product sources and whether one or multiple finished items are required in the first release.
- Whether users may choose direct mode or a maintained BOM per plan when their company defaults to direct planning.
- Whether job start requires receipt of a specific material request, or whether material availability is informational for unplanned work.
- How actual consumption and finished-goods valuation are approved, and which roles may create/submit system-generated BOMs.
