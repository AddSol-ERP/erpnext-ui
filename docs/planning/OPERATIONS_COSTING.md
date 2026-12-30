# Operations costing and operations schedule

Addition to `erpnext_ui`: how the *work* in an estimate is classified,
priced and compared against what manufacturing actually did.

Material and operations stay separate on purpose:

* **Material** is `Cost Head` on `PreDesign Cost Item` -> BOM Item -> PO / PI, and
  is reported by `PreDesign Cost Variance` (see [PREDESIGN_COST.md](PREDESIGN_COST.md)).
* **Operations** use one `Operation Head` on the schedule plan and operation rows, and
	are reported by `Operation Cost and Schedule`.

Operation Head is separate from material Cost Head; the existing material reports are untouched.

---

## 1. The Operation Head master

| DocType | Purpose | Seeded rows |
| --- | --- | --- |
| `Operation Head` | One group for planned operations and their actual Work Order / Job Card activity. | Winding Labor, Assembly Labor, Machine Time, Testing, Subcontract, Packing, plus legacy phase names retained for migration compatibility. |

It mirrors `Cost Head` (`autoname` = the name field, `parent_*`, `is_group`,
`sort_order`, `disabled`) so filters and grouping behave identically. It has no
`line_type`: an operation line is never material.

`Operation` remains the *activity*. It is not renamed, re-parented or given a new
classification - it only carries **defaults** (see below).

Seeding (`master_data.ensure_operation_heads`, patch
`erpnext_ui.patches.planning.seed_operation_heads`) is idempotent: missing rows
are created, existing rows are never touched.

---

## 2. Custom fields (all `custom_`, created in `install.create_predesign_custom_fields`)

| DocType | Field | Type | Notes |
| --- | --- | --- | --- |
| `Operation` | `custom_operation_head` | Link -> Operation Head | master default |
| `Operation` | `custom_budget_rate` | Currency | per hour, company currency; **never seeded** |
| `BOM Operation` | `custom_operation_head`, `custom_budget_rate`, `custom_operation_percent`, `custom_finance_percent` | Link / Currency / whole-number percentages | covers `Routing.operations` *and* `BOM.operations` (one child DocType); each percentage is 0–100 and each Routing total is at most 100 |
| `Work Order Operation` | same four | Link / Currency / whole-number percentages | snapshot, written while the Work Order is still a draft |

`custom_` keeps them clear of anything ERPNext may add. Existing non-prefixed
fields this app already owned (`Item.cost_head`, `Quotation.predesign_cost`,
...) are not renamed.

**Budget rate vs `hour_rate`**: `custom_budget_rate` is the planning rate and is
read first. When it is blank the reports fall back to ERPNext's Workstation hour
rate (`BOM Operation.hour_rate`, already carried along by `get_routing()` /
`set_work_order_operations()`), so a site that has never entered a budget rate
still reports numbers instead of silent zeros.

Two rules keep that honest:

* the fallback is applied **at read time only** - neither a hook nor the backfill
  ever writes `hour_rate` into `custom_budget_rate`, so a workstation rate can
  never become stored budget data by accident;
* the report's **Rate Source** column says which of the two priced each row
  (*Budget Rate* / *Workstation hour_rate*), so a fallback row is never mistaken
  for an approved one.

The two progress weights follow the same Routing → BOM → Work Order path, but
are not defaults on the Operation master. Blank values contribute zero and
explicit zeroes are copied. Routing validation rejects non-whole values, values
outside 0–100, and a total above 100 for either dimension. Work Order values are
read-only snapshots so later changes to a Routing or BOM do not rewrite the
progress basis of existing manufacturing work.

`hour_rate` itself still drives ERPNext's `operating_cost`; this app reads it only
as the labelled fallback above and never writes it.

---

## 3. Inheritance: why a hook is needed at all

ERPNext moves operation rows through three **explicit field lists**:

1. `BOM.get_routing()` - Routing rows -> BOM (`sequence_id, operation, workstation,
   workstation_type, description, time_in_mins, batch_size, operating_cost, idx,
   hour_rate, set_cost_based_on_bom_qty, fixed_time`);
2. `WorkOrder.set_work_order_operations()` - BOM rows -> Work Order (same style);
3. `WorkOrder.get_items_and_operations_from_bom()` / Production Plan / Sales Order
   creation, which call (2).

None of them knows about a custom field, so heads and rates stop at every hop.
There is also no `set_work_order_operations` hook to extend. So
`events/operations.py` re-fills the blanks on `validate`:

| Hook | When | Source order |
| --- | --- | --- |
| `sync_routing_operation_heads` | `Routing.validate` | Operation master |
| `sync_bom_operation_heads` | `BOM.validate` (after `enforce_cost_head_on_purchase`) | Routing row -> Operation master |
| `sync_work_order_operation_snapshots` | `Work Order.validate` | BOM row -> Operation master |

The budget rate stops there on purpose: `hour_rate` is **not** written into
`custom_budget_rate` by any hook or by the backfill. It is used as a fallback at
report read time only (see *Budget rate vs `hour_rate`* above), so no migration or
save can ever turn a Workstation rate into stored budget data.

Properties that make this safe:

* **Frappe composes `controller.validate` first and the `doc_events` handler second**
  (`frappe.model.document.compose`), so `set_routing_operations()` /
  `validate_operations()` have already run.
* **Blank fields only** - `fill_plan()` returns `{field: value}` for fields that are
  empty; `apply_fill_plan()` re-checks before writing. A value a user typed on a
  Routing row or on a Work Order row always survives the next save.
* **Submitted Work Orders are skipped entirely** (`docstatus != 0` returns). A
  submitted Work Order is history; rewriting it would change what the report says
  happened.
* **Matching**: Routing rows match BOM rows on `(operation, sequence_id)`. Work
  Order rows are grouped by their own `bom` field (a multi-level BOM concatenates
  several BOMs and renumbers `idx`), then matched by position within each group -
  exact when the counts agree, `(operation, sequence_id)` otherwise - and any row
  still unresolved falls back to the Operation master.

---

## 4. Operation Schedule Plan: planned dates by head

Standalone, submittable `Operation Schedule Plan` linked to a specific Sales
Order item and its Project, and optionally to a Quotation and PreDesign Cost.
The former Work Order reference is retained only for historical data. Each
`Operation Schedule Plan Item` contains an `operation_head`, `start_date`,
`end_date`, and an optional Hold Point selected from reusable approval rules. A head appears at most once per plan.
The schedule has no Operation, planned time, budget rate, or amount fields.

The plan has two separate assignment tables. `Plan-Level Resource Assignment`
rows apply to the whole plan and have no Operation Head. `Operation Schedule
Plan Resource` rows remain tied to one Operation Head. Both can assign an
Employee, Workstation, or `Outsourced Team`, and can store planned capacity and
its UOM. Capacity Unit fields link to ERPNext's UOM master; Outsourced Team
defaults can prefill the capacity and UOM.

`Resource Type` selects the resource source and its Assignment Scope:
`Plan-Level`, `Operation-Level`, or `Both`. Existing types default to
`Operation-Level` so existing operation assignments keep working. The form
filters types by table scope, and server validation enforces that scope,
requires exactly the corresponding fixed Link field, and checks that the type
and selected resource are active for new assignments. Existing assignments
remain readable and unchanged historical rows remain valid after a master is
made inactive. `Allow Multiple Resources` applies within each scope: for an
operation-level type, per Operation Head; for a plan-level type, once per plan.
The master is global, consistent with Operation Head.

`Outsourced Team` records link to ERPNext Supplier, so one Supplier can own
multiple independently assignable teams. Team names are unique per Supplier.
Inactive Suppliers and teams cannot be newly assigned. Both team and type
records are protected from deletion while referenced. Resource assignment is
planning data only; it does not create or update manufacturing or purchasing
documents. Availability calendars, team members, skills, and capacity conflict
calculation remain future work; planned capacity is stored but is not checked
for conflicts across plans or between assignment scopes.

PreDesign Cost totals and margin use material / service / overhead only.
Operation Schedule Plan dates, resource assignments, and capacity values never
affect material variance or PreDesign Cost margin.

The **Operation Cost and Schedule** report compares planned head dates with the
Work Order operations grouped under that head. Actual start and end are derived
from Job Card Time Log `from_time` and `to_time`; actual hours continue to use
logged minutes. Work Order planned hours and cost remain Work Order measures,
not schedule-plan values.

---

## 5. Migrating existing data (dry run first)

`erpnext_ui/api/operations.py`, exposed through the script report
**`Operation Head Backfill`** (roles: the five report roles) plus an
*Apply Backfill* button that only a System Manager sees:

1. `preview_head_backfill()` - the **dry run**: every blank head/rate field a
   mapping could fill, with the exact value that would be written, plus the
   records deliberately left alone. Nothing is written by running the report.
2. `apply_head_backfill()` - System Manager only, the same list, written.

Rules the apply path never breaks:

* blank fields only (re-read immediately before each write);
* only this app's Operation Head and budget-rate fields are writable - the plan is filtered against
  `master_data.OPERATION_HEAD_FIELDS` before anything is written, so ERPNext
  columns such as `hour_rate`, `operating_cost`, `base_hour_rate`,
  `time_in_mins` are unreachable;
* draft Work Orders only; submitted Work Orders are listed as *Skipped - Work
  Order is submitted*, never written;
* the budget rate is never seeded. `master_data.OPERATION_HEAD_HINTS` maps the
  17 fixture operation names to (cost head, schedule head) only - a rate is a
  reviewed migration, not a default.

The patches `seed_operation_heads` and `rework_operation_schedule` (registered
under `[post_model_sync]`) create missing head rows, migrate legacy mappings,
and copy legacy PreDesign Cost operation rows into standalone schedules. The
source rows are retained; old custom fields stay hidden and read-only. Dates are
not guessed for legacy rows, and submitted Work Order snapshots are not changed.

---

## 6. Reports

### `Operation Cost and Schedule` (detail, ref_doctype `Work Order`)

Filters: `company` (required), **`project` or `work_order` (at least one
required** - the report can never silently scan the site), `operation_head`.

One row per Project + Sales Order line + Operation Head, plus planned-only rows for heads that
have no matching Work Order operation and a Total row (`is_total: 1`). All Work
Order operations under a head are combined. Draft Work Orders are included;
cancelled ones are excluded.

| Column | Meaning |
| --- | --- |
| Operation Schedule Plan dates | dates by `(project, sales_order_item, operation_head)` when exactly one submitted plan exists; unlinked plans are shown separately and ambiguous plans are not selected |
| Effective Rate / Hr | `custom_budget_rate` (row snapshot -> Operation master) falling back to `hour_rate` - all in company currency |
| Rate Source | *Budget Rate*, *Workstation hour_rate*, or a mixed/missing-rate indication |
| Planned Hours / Planned Cost | Sum of Work Order Operation minutes ÷ 60 (hours), and each operation's hours × its budget rate |
| Actual Hours / **Actual at Budget Rate** | Sum of matched Job Card log effort across all operations under the head; cost applies each operation's rate - **an effort indicator, not payroll cost and not a financial actual** |
| Hours Variance | actual − planned in hours (red when positive = over plan) |
| Planned Start / End | Operation Schedule Plan Start Date / End Date by Operation Head, with Work Order planned dates as a fallback when no schedule date exists |
| Actual Start / End | earliest `from_time` across all head operations → latest `to_time` across all head operations |
| Start Variance (Days) | actual start date − planned start date (red when positive) |
| End Variance (Days Late) | actual end date − planned end date (red when positive) |
| Note | row-level caveats (no budget rate, no Job Card time, open time log, no planned schedule) |

ERPNext stores operation time in minutes; the report converts each operation to
hours, prices each one at its resolved rate, then sums the results by Project and
Operation Head. Effective Rate / Hr is the resulting weighted rate for the group.

**Effort vs elapsed** are two different things and both are reported:

* *effort* = `SUM(Job Card Time Log.time_in_mins)` - drives Actual Hours;
* *elapsed* = earliest start → latest finish - drives the schedule columns.

**Linking**: `Job Card.operation_id` holds the `Work Order Operation.name` set by
`WorkOrder.create_job_card()` and is the primary key. Job Cards created without it
fall back to `(work_order, operation)`. Corrective Job Cards and Job Cards with no
work order are excluded. The message reports how many rows matched, how many Job
Cards could not be matched (*link quality*) and how many corrective cards were
excluded - an unmatched row is announced, never silently dropped.

**Head resolution**: `Work Order snapshot, falling back to the Operation master`, so
rows created before the snapshots existed still report. A row with no rate at all -
neither `custom_budget_rate` nor `hour_rate` - shows 0 and says so in its Note
instead of presenting a plausible zero; the message counts those rows too.

The report groups by Project + Operation Head so its row matches the schedule plan grain.
Actual Start is the earliest Job Card Time Log `from_time` across every operation
under that head; Actual End is the latest `to_time`. Variances are calculated
once per head, not repeated on individual operation rows. The Operations and
Work Orders columns identify the records included in the group.

### `Operation Cost Schedule Summary` (ref_doctype `Project`)

The same rows grouped per Project (+ Total), including *Work Orders*, *Operations*,
*Late Operation Heads*, the earliest planned start, latest planned finish, earliest
actual start, and latest actual finish. These project date ranges are aggregated
from the detail rows; each report has a button to jump to the other.

Both reports: `add_total_row: 0` (the Total row comes from the merge), the five
report roles, `options: "currency"` on every currency column.

---

## 7. What is deliberately *not* touched

* No Stock Entry valuation, Stock Ledger Entry or GL entry is read or written.
* ERPNext's `planned_operating_cost` / `actual_operating_cost` /
  `total_operating_cost` are neither read nor changed - they are priced at the
  Workstation hour rate; these reports are priced at `custom_budget_rate` and
  label themselves accordingly.
* Submitted Work Orders, existing hour rates and existing head mappings are
  never rewritten.
* `Job Card` remains the only source of actual schedule and effort data: there is
  no custom scheduling engine, no alternative time log, no re-prediction of dates.
* Planned dates are only calendar-correct once Workstation working hours and
  holiday lists exist; otherwise they are start + duration. The report says so in
  its message instead of hiding it.

### Project operation progress

Project operational and financial progress are separate from ERPNext's native
`Project.percent_complete`. A Work Order operation contributes its two Routing
weights only after a submitted Job Card for that operation has status
`Completed` (the Desk action is Finish). Job Cards match the operation by
`operation_id`; older cards without that link fall back to Work Order + Operation.
Draft, cancelled and corrective Job Cards do not count.

Each submitted Work Order's finished-operation totals are capped at 100% per
dimension. Project progress is the quantity-weighted average of those Work Order
totals across Work Orders with operation rows and positive planned quantity. A
missing readable Work Order or Job Card scope yields no progress data rather
than exposing counts. The Project list card and overview show both percentages;
native Project completion remains visible as its own value.

## 8. Rollout

See [CUTOVER.md](CUTOVER.md) for the install order; the short version:

```bash
bench --site <site> install-app erpnext_ui   # first time only
bench --site <site> migrate                            # syncs DocTypes, fields, seeds heads
bench --site <site> clear-cache
```

Then: open **Operation Head Backfill** -> review the preview -> *Apply Backfill*
-> open **Operation Cost and Schedule** with a Project or Work Order and check the
message before trusting the numbers.

## 9. Decision record

**Budget rate source - decided: Option B with an `hour_rate` fallback.**

`custom_budget_rate` stays the planning rate (seeded blank, maintained by the
site - the backfill preview never writes a rate). When it is blank, both the
inheritance hook and the report fall back to ERPNext's `hour_rate`, and the
report labels the row's rate source so the fallback is visible. What was
*rejected* was Option A (drop the field and price purely at the Workstation
rate): it would have tied every planning number to workstation configuration
that is currently 0 on this site, and left no room for a finance-approved rate.
