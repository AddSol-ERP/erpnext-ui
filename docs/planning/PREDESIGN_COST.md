# PreDesign Cost and cost-variance tracking

Pre-order cost estimation for the ETO flow: a submitted **PreDesign Cost**
(one per Project, Cost Head level) is compared against the three spend
layers that follow it, so a Project's budget vs. commitment vs. invoice can
be read in one report.

```
PreDesign Cost  ->  BOM Estimate  ->  Committed PO  ->  Actual PI
   (budget)         (engineering)      (ordered)        (invoiced)
```

This feature lives in `erpnext_ui`. The DeVoltrans workflow app keeps
the Shree conversion action and calls the optional conversion integration. The
variance report uses `Purchase Order Item.custom_work_order` when that field is
available; it can still run without the field, but Work Order filtering is then
unavailable. No ERPNext or Frappe core file is modified.

---

## 1. Setup

1. Add this app to the bench, install it on the target site, then migrate:
   `bench get-app <repository>`; `bench --site <site> install-app erpnext_ui`;
   `bench --site <site> migrate`. Install the workflow app as well for Shree
   conversion and Work Order traceability integration. Migration syncs the
   PreDesign Cost DocTypes, costing reports, standalone Operation Schedule Plan
   DocTypes, custom fields, workspace, and patches below.
2. Patches (registered in `patches.txt` under `[post_model_sync]`, all
   idempotent):
   * `patches/predesign_seed_cost_heads.py` - creates the starter Cost
     Heads (`master_data.COST_HEADS`) on existing sites; fresh installs get
     the same list from `install.setup_after_install`. The settings default
     Cost Head is assigned after seeding, because Frappe initializes Single
     DocTypes before it runs the `after_install` hook.
   * `patches/predesign_backfill_links.py` - fills *blank* Project /
     Sales Order / `predesign_cost` links on existing documents, matched
     through `Quotation.custom_project` + `Quotation.predesign_cost` (the
     exact pair the Shree button writes). Re-running is a no-op.
   * `patches/set_costing_module_ownership.py` - updates the existing custom
     fields' Module ownership without changing their values.
3. Custom fields (created by `erpnext_ui.planning_setup.create_predesign_custom_fields`,
   skip-if-exists):
   * `Item.cost_head` - Link -> Cost Head, the single source for every
     layer's grouping;
   * `Quotation.predesign_cost`, `Sales Order.predesign_cost`,
     `Project.predesign_cost` - Link -> PreDesign Cost (the Quotation is
     the editable side; the other two are written by the back-fill).
4. Roles for the reports and whitelisted helpers: **Sales Manager,
   Purchase Manager, Accounts Manager, System Manager, Projects Manager**
   (`predesign_queries.REPORT_ROLES`; Administrator always passes).

## 2. Data model

| DocType | Kind | Purpose |
| --- | --- | --- |
| `PreDesign Cost` | submittable, `PDC-.YYYY.-.#####` | The estimate: header (`cost_date`, `currency`, `selling_price`, read-only `quotation` / `sales_order` / `project`, derived `status`, `revision_no`) + `PreDesign Cost Item` rows (`cost_head`, `description`, `qty`, `base_price`, derived `amount` / `line_type`). |
| `Cost Head` | grouping master | Flat list with optional `parent_cost_head` (tree used by the report's Cost Head filter), `line_type` (Material / Service / Overhead), `sort_order`. Never called "Cost Center" or "Costing". |
| `PreDesign Cost Settings` | single | `enforce_cost_head_on_purchase`, `default_cost_head` (set to *Other / Unclassified* after seeding when blank), `require_predesign_cost_on_quotation`, `allow_duplicate_cost_heads`. |
| Report roles | - | See §1. |

Footer math (controller, `doctype/predesign_cost/predesign_cost.py`):
`total_cost = sum(item.amount)` (material / service / overhead only),
`margin_amount = selling_price − total_cost`,
`margin_percent = margin / selling × 100` (0 when no selling price).
`status` is derived on every save and by the db-level link hooks:
`Draft → Submitted → Linked to Quotation → Converted to Order / Cancelled`.

Operation planning is a separate **Operation Schedule Plan** DocType, linked to
the Project and optionally to a Quotation, Sales Order, and PreDesign Cost. Each
row contains one Operation Head with required Start Date and End Date. The plan
has no individual Operation, planned time, or cost fields and does not
contribute to PreDesign Cost totals or margin. Operation dates and actuals are
reported in [OPERATIONS_COSTING.md](OPERATIONS_COSTING.md), never in material
reports.

`selling_price`, `margin_amount`, `margin_percent` are at **permlevel 1**.

## 3. The four layers (all SQL in `api/predesign_queries.py`)

Every statement is parameterised; grouping happens in SQL (one query per
layer plus a bounded BFS over BOM links) - no N+1 fetches, no hardcoded
company or currency.

1. **PreDesign** - the submitted PreDesign Cost governing the Project:
   `COALESCE(PreDesign Cost.project, Quotation.custom_project)`, one per
   Project, *latest creation wins*. Blank `cost_head` on a line falls back
   to the settings' `default_cost_head`.
2. **BOM Estimate** - Work Orders of the Project (`docstatus = 1`) scaled by
   **WO qty**, plus submitted *active* project-level BOMs, deduplicated so
   nothing is counted twice (a sub-assembly already exploded into its
   parent's flat items is skipped; a BOM containing a counted WO BOM is
   skipped). Amount per row = `(row.amount / bom.quantity) × multiplier`,
   read from `BOM Explosion Item` when the BOM has been exploded and from
   `BOM Item.base_amount` otherwise.
3. **Committed** - submitted Purchase Order lines (closed included,
   cancelled excluded) as `base_net_amount` (company currency).
4. **Actual** - submitted Purchase Invoice lines as `base_net_amount`,
   returns net off (a credit note carries a negative amount). The
   *Include Landed Cost* filter adds `Purchase Receipt Item.landed_cost_
   voucher_amount` of the row linked via `Purchase Invoice Item.pr_detail`.

**Cost Head** for a purchase/BOM row: `Item.cost_head`, blank ->
`default_cost_head`.

**Project allocation** of a purchase line:

* PO: line `project` -> line `custom_work_order`'s WO `project` -> PO header
  `project`;
* PI: line `project` -> PO line's WO `project` -> PO line `project` -> PO
  header `project`.

Rules of thumb:

* connected (some link present) but resolves to no Project -> the special
  allocation **`Unallocated`**;
* resolves to the Project but its Cost Head has no PreDesign line (default
  head exempt) -> **`Unallocated / Not in PreDesign`**;
* no connection at all -> the line belongs to no Project and is left out of
  the project report (it only surfaces in the summary's message count).

## 4. Reports

### `PreDesign Cost Variance` (detail, B1)

Filters: `company`, `project` (required), optional `work_order`,
`cost_head`, `show_item_detail`, `include_landed_cost`. One row per
`(cost_head, allocation[, item])`, sorted with the two special allocations
after the real ones, then a per-row **Total** (`is_total: 1`).

* Chart: top 10 Cost Heads by PreDesign amount, four datasets (PreDesign
  Cost / BOM Estimate / Committed PO / Actual PI).
* Message: plain-language caveats - Unallocated rows, heads the estimate
  does not budget, landed cost on, item-detail on.
* Currency columns carry `options: "currency"`; every row carries a
  `currency` key.
* **Item detail caveat**: PreDesign lines have no item dimension - in that
  mode they show on their own row per Cost Head with the description as
  *Item Name* and a blank *Item*; compare budget vs. actual with the filter
  off.

### `PreDesign Cost Variance Summary` (B2)

Filters: `company`, optional `customer`, `from_date` / `to_date`. One row
per submitted Sales Order + Total, aggregating the same four layers over
the Sales Order's Project. The message reports committed lines that resolve
to no Project (`summary_unallocated_amount`) - they cannot be shown per
Sales Order.

### `Items Without Cost Head` (B3)

Housekeeping list: enabled Items whose `cost_head` is blank (filters:
`item_group`, `item_code` contains, `include_disabled`, `limit`). The JS
adds the *Bulk Assign Cost Heads* button (§5).

All three reports: `add_total_row: 0` (the Total row comes from the SQL
merge), `roles` = the five report roles, no `filters` table in the JSON.

## 5. Whitelisted helpers (`api/predesign.py`)

All three are gated by `REPORT_ROLES` and take/return plain JSON:

* `get_predesign_variance(filters)` - columns + rows + message + chart of
  B1 for dialogs/other pages;
* `import_from_excel(file_url)` - reads CSV / XLSX / XLS as
  `{columns, rows}` with the header slugified through `HEADER_ALIASES`
  (`"Cost Head"` -> `cost_head`). Parsed with the **stdlib `csv` and
  Frappe's own xlsx/xls readers - the app deliberately has no pandas /
  openpyxl dependency**;
* `assign_cost_heads_from_csv(rows, dry_run)` - bulk `Item.cost_head`
  assignment. The dry run only validates and reports `would_update`; an
  apply with any error refuses to write anything (fix the sheet and
  re-send). Commits are its own (the test suite patches `frappe.db.commit`).

## 6. Enforcement and links (`events/predesign_cost.py`)

* `enforce_cost_head_on_purchase` - optional submit gate wired to
  Material Request / Purchase Order / BOM `validate`; acts **only on the
  submit transition** (`docstatus == 1`), so drafts stay editable. Blocked
  items are listed in the error message.
* Quotation `validate` keeps the one-to-one pair:
  `Quotation.predesign_cost <-> PreDesign Cost.quotation` (reverse side is
  a db-level write - the estimate is usually already submitted). Only a
  **submitted** estimate may be linked; a Quotation already holding an
  estimate refuses a second one. `require_predesign_cost_on_quotation`
  turns this into a submit gate.
* Quotation `on_cancel` / `on_trash` release the reverse link (running
  before the back-link check) but **keep** `Quotation.predesign_cost` as
  history; `PreDesign Cost.on_cancel` clears stale Project/Sales Order
  references. A **converted** estimate (Project or Sales Order set) cannot
  be cancelled or amended (`before_cancel`).
* Shree/Start back-fill (`api.quotation_start.start` -> `link_after_conversion`):
  after the Project and draft Sales Order are created, the linked estimate
  gets `project` / `sales_order`, status `Converted to Order`, and
  `Project.predesign_cost` / `Sales Order.predesign_cost` are filled -
  blank fields only, so a re-run is idempotent (`already_started: True`).
  With **no** linked estimate the conversion still succeeds: one deduped
  Comment (`"... no PreDesign layer ..."`) is left on the Project so the gap
  is visible in the variance report. Every failure is logged, never raised.

## 7. Client side

* `public/js/predesign_cost.js` - *Import Lines from Excel* (drafts) and a
  *PreDesign Variance* shortcut when the Project is set.
* `public/js/quotation.js` - Cost Head query + link button on
  `predesign_cost`.
* `public/js/sales_order.js`, `public/js/project.js` - navigation buttons
  to the linked estimate.
* B3 report JS - *Bulk Assign Cost Heads* upload with dry-run preview.

## 8. Notes and caveats

* **Operations are not in these reports**: `get_predesign_rows` reads only
  `tabPreDesign Cost Item`, so material reports, the four layers and conversion
  back-fill are unaffected by Operation Schedule Plans. Operation budgets are
  compared in `Operation Cost and Schedule`
  ([OPERATIONS_COSTING.md](OPERATIONS_COSTING.md)).
* **Currency assumption**: PreDesign amounts are assumed to be in the
  company currency; the BOM / PO / PI layers are read from `base_*`
  (company currency) fields. A multi-currency estimate must be entered in
  company currency for the variance to be meaningful.
* **Import path rule**: DocType and report controllers use the module package
  path `erpnext_ui.erpnext_ui.doctype.…` and
  `erpnext_ui.erpnext_ui.report.…`.
* Server-side only: every rule above is enforced in controllers/hooks;
  Client Scripts are UX. No stock valuation, Stock Ledger or GL code was
  changed - the report only reads documents.
* The combined feature and Shree integration suite remains in the DeVoltrans
  workflow app at `addsol_devoltrans_custom.tests.test_predesign_cost`; run it
  after both apps are installed.
  purchase documents in the fixture are seeded with `ignore_validate` +
  db-level docstatus so the suite never posts a GL entry.
