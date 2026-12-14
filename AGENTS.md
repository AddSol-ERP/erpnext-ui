# AGENTS.md — Working on `erpnext-ui`

Frappe v15 app (`erpnext_ui`) that ships a **React 19 SPA alongside Frappe
Desk**. It is a shell over stock ERPNext/HRMS doctypes, plus the Planning
module’s costing and schedule DocTypes, other UI-owned DocTypes, seeded
Workflows, and print formats.

**Architecture, business rules and endpoint contracts → `MEMORY.md` (repo root).**
Read it before making a non-trivial change. This file is the operating contract.
For Planning behavior and the app cutover sequence, read `docs/planning/README.md`
and its linked specifications before changing costing or schedule logic.
**UI consistency rules → `docs/UI_DESIGN_REVIEW.md`** — the design language
(radius, elevation, status tokens, buttons, containers, states, motion) is
mandatory for new and changed screens; see the checklist in §4.

---

## Responsive layouts and scrolling

- Design pages, components, forms, dialogs, lists, tables and child tables for
  mobile, tablet and desktop. At each size, keep labels, values, validation
  messages and primary actions readable and reachable; allow long text to wrap
  or truncate with access to its full value.
- Prefer one vertical scrolling surface for each page or dialog. Avoid nested
  vertical scroll regions, independently scrolling panes and unnecessary
  fixed heights, especially inside forms, tables and dialogs. A bounded scroll
  region is acceptable when the interaction requires it (for example, a long
  picker or a viewport-sized dialog); keep it keyboard accessible and do not
  hide controls or content.
- Give modal bodies consistent, comfortable vertical padding between their
  content and the header and footer on mobile, tablet and desktop. Prefer the
  shared `AppModal` spacing; when overriding it for a specialized layout,
  preserve appropriate top and bottom breathing room without stacking
  excessive padding on nested sections.
- Do not make phone users scroll horizontally to work with ordinary tables or
  child tables. Use responsive rows or cards with field labels and the same
  editing, viewing, attachment and delete actions. Preserve desktop table
  behavior and data; avoid duplicating editable state between layouts.
- Check affected layouts at mobile, tablet and desktop widths, including long
  text, empty and populated data, validation errors and dialog actions. Verify
  touch targets and keyboard access. Use browser-based checks when practical,
  and report when visual or interactive verification was not possible.

## Consistent screen experience

- Every screen should use the same professional visual language and shared
  layout/control components wherever they fit. A screen supplies its data and
  domain-specific content; it should not recreate standard page structure,
  filter, sort, view, pagination or action controls.
- When a screen needs behavior the shared components do not support, extend the
  shared component API so other screens can use it too. Before adding a
  screen-specific layout or control, identify the reason and tell the user
  which screen would diverge and why.
- Treat visual differences between screens as a defect unless they are an
  intentional, documented consequence of different workflows. Check the same
  layout at mobile, tablet and desktop widths.

---

## 1. Commands

All frontend commands run from `erpnext_ui/frontend/`.

| Task | Command |
|---|---|
| Dev server | `npm run dev` — needs `.env.development` (`VITE_API_BASE_URL`, `VITE_API_TOKEN`) |
| **Build** | `npm run build` — see §2, this is not optional |
| Lint | `npm run lint` (eslint flat config, `src/components/ui/**` and `src/context/**` are exempted from `react-refresh/only-export-components`) |
| Python format/lint | `pre-commit run --all-files` (ruff, eslint, prettier, pyupgrade) |
| Seed/refresh workflows | `bench migrate` — seeder is on `after_migrate`, **not** `after_install` |

### 1.1 Tests

**There is no `test` script and no test framework.** A hand-rolled Node harness
lives in `erpnext_ui/frontend/.smoke-tmp/` — two suites, both framework-free and
browser-free:

```bash
# Business-logic assertions over lib/docTransition, lib/leaveApproval,
# lib/profileFlags, LinkField/searchTerm and config/storePurposes
SSR_ENTRY=.smoke-tmp/rules.jsx SSR_OUT=.smoke-tmp/out-rules \
  npx vite build --config .smoke-tmp/vite.config.mjs
node .smoke-tmp/out-rules/entry.mjs        # -> "670 passed, 0 failed"

# SSR render smoke test (Leave/Attendance/Expense forms, GenericForm,
# DocStatusField, EmployeeDocuments) with fetch and the API stubbed to throw
npx vite build --config .smoke-tmp/vite.config.mjs
node .smoke-tmp/out/entry.mjs              # -> "all forms render"

# Store + Employee Self Service surfaces AND the Purchase Receipt picker and
# line dialog: no translation key leaks, Stock Entry's posting date/time
# default to today/now, all nine ESS tile names render, and a weighed receipt
# line shows its derived factor with NO factor input anywhere.
#
# SSR_MODAL_STUB=1 is REQUIRED. Radix's Dialog renders through a Portal, so a
# real AppModal yields an empty string under renderToString and nothing inside a
# dialog can be asserted. The stub (.smoke-tmp/AppModalStub.jsx) renders
# title/children/footer inline. Without it this suite fails 9 assertions.
SSR_MODAL_STUB=1 SSR_ENTRY=.smoke-tmp/storecheck.jsx SSR_OUT=.smoke-tmp/out-store \
  npx vite build --config .smoke-tmp/vite.config.mjs
node .smoke-tmp/out-store/entry.mjs        # -> "151 passed, 0 failed"
```

All three are green. Current: **rules 670 passed / 0 failed**, **forms "all
forms render"**, **store 151 passed / 0 failed** — each exits `0`. Before
2026-12-12 the store suite's three failures and the rules suite's thirty-two
were pre-existing and gated on *"no new failures against a measured baseline"*;
both sets are now closed and catalogued in `docs/UI_DESIGN_REVIEW.md` §5. Any
new failure is therefore a regression, not an inherited one. Always rebuild a
suite before running it — the committed `out-rules/entry.mjs` lags `rules.jsx`,
so running it cold executes a month-old test set.

> The "restore by name" rule below covers *churn* — rebuilding an unchanged
> suite. When you have edited `storecheck.jsx` (or `rules.jsx`) the rebuilt
> `out-store/` **is** the artifact: commit it, don't restore it, or the
> committed bundle stops matching the source that produced it.

> ⚠️ **Running these dirties tracked files.** `out-rules/`, `out-store/` and six
> other `out-*/` directories are **committed to git** (≈3 MB). `out/` is the
> exception — it is untracked. Restore each one by name
> (`git checkout -- erpnext_ui/frontend/.smoke-tmp/out-rules`, …) after running,
> and don't commit the churn. **Do not blanket-checkout `.smoke-tmp/`** — that
> reverts `rules.jsx` as well and silently discards gate edits.

**The rules suite also audits routing.** It parses every `path=` in `App.jsx` and
every `navigate()` literal under `src/`, and asserts that each target resolves to
a registered route — *and* that a target matched only by a generic `:doctype`
route names a real doctype from `config/doctypes.js`. The second check is the
one that matters: `/store/:doctype/:name` **does** match `/store/delivery/DN-1`,
it just matches the wrong thing, which is how a dead route shipped. Adding a
`navigate()` to a page whose detail route was never registered fails the build.

**No dashboard hero.** `DashboardHero` rendered the page's own subtitle inside a
card directly beneath the top bar, which already showed that subtitle from
`setHeader` — so every dashboard opened with a full-width strip repeating what
the header said, and the tiles, which are the actual content, started below the
fold. Store and ESS had dropped it with that reasoning recorded in place; the
other seven dashboards had not, which is why it read as deliberate. The
component is deleted. The subtitles stay: they are what `setHeader` shows, and
that is the one place the page's context line should live.

**A Material Request picks its project and Required By date ONCE, on the
header.** The form used to carry Project on every item row (except production),
so the user re-read the same bill of materials once per line and two rows could
disagree about the project — an indent quietly requesting material for two
projects, which `validate_with_previous_doc` never catches because it compares
rows against the source document, not each other. The header Project is now
shown for **every** purpose and an explicit change copies it onto every row.
Rows keep their own Project control afterwards so an individual line can still
name an exception.

Only a **production** request also fills the items from the project's BOM. It is
**additive**: rows already carrying an item survive, BOM lines already present
are skipped, and one spare empty row is left at the end. Quantities prefill with
the **outstanding gap**, not the full BOM quantity — re-requesting what is
already pending is how duplicate indents happen. The other purposes copy the
project and let the row item picker choose from its BOM.

The header **Required By** date is global in the same way: changing it rewrites
every item row and any line being composed in the add-item modal. New rows
default to it. A row's date stays editable afterwards, but `Material Request
Item.schedule_date` is mandatory even though the header field is optional, so
the form validates a blank row date before the save instead of letting a
MandatoryError name nothing.

ERPNext still stores `project` and `schedule_date` per item row, so the header
project is copied onto every row and **stripped back off before the save** —
Material Request has no header project column — and on edit it is recovered from
the first row that carries one.

**Never stack one modal on another in the Store module.** The Purchase Receipt
picker used to open a line-entry dialog *on top of* the picker dialog, so adding
an item meant two overlays and dismissing two to get back to the receipt — and on
a phone the picker stayed fully rendered behind the form, so it was impossible to
tell which surface was being edited. List-and-form is now **one modal**
(`ReceiptItemWorkbench`) holding two sections. It is a dialog *deliberately*:
rendered inline on the receipt page it grew the document instead of the surface,
so the user scrolled the page to work a line and lost sight of the receipt they
were building. `AppModal` already caps the body at `max-h-[95vh]` with
`overflow-y-auto`, so the page never grows. The invariant is **exactly one**
dialog — never two, and never zero. It splits into two columns from `md`
up and shows **one pane at a time below `md`**: that is a content decision, not a
width one, because the list is a scrolling column and the form is a tall stack of
number fields, and side by side on a phone both get clipped. The pane swap is
driven by CSS breakpoints, not a JS media query, so there is no render to
disagree with the stylesheet after a resize.

The line fields live in `ReceiptLineForm`, shared by the workbench and the tray's
Edit dialog, so the measured-total logic cannot drift between the two entry
points.

The two surfaces are mutually exclusive on **open state**, never on purpose:
`<ReceiptLineDialog show={!!editingRow && !pickerOpen}>`, and the line dialog is
**not** gated on `fromPo`. Gating it on the purpose shipped a dead Edit button —
on a PO receipt the button set `editing`, and the only surface reading `editing`
for that purpose was the workbench, which was closed, so nothing appeared at
all. Picking a line inside the workbench also sets `editing`, and that must
render in the workbench's own pane rather than in a dialog on top of it.

**A null query parameter arrives at Python as the four-character string
`"null"`.** `new URLSearchParams({employee: null})` serialises it that way, Frappe
copies query params into `frappe.form_dict` verbatim, and the string is *truthy*
— so `employee = employee or my_employee` keeps it and the endpoint then reads a
document literally named `null` (`DoesNotExistError: Employee null not found`).
`get()` in `services/api.jsx` therefore strips `null`/`undefined` before
building the query string, and `get_checkin_logs` also normalises
`""`/`"null"`/`"undefined"`/`"None"` server-side. **Both halves are required:**
a bundle predating the client fix keeps sending `employee=null` until it is
redeployed. Empty strings are deliberately *not* stripped — `""` is a real "no
filter" for filter fields.

**`api.py` endpoints that take an `employee` must authorise it through
`_get_scope`, never trust it.** An employee code is trivially guessable
(`HR-EMP-00001, HR-EMP-00002, ...`), so accepting one unchecked turns a
self-service endpoint into a company-wide reader. `get_checkin_logs` is the
worked example: ESS passes nothing and the server falls back to the session's
own Employee, the Attendance report passes the row's employee, and the named
Employee is admitted only if `scope["can_view_others"]` holds *and* a
department-restricted scope actually contains them.

It **throws** rather than silently substituting the caller's own employee, which
is what `leave_balance_employees` does. Substitution is right for a list scoped
by permission; for a punch log it would show one person's check-ins under
another person's name in a report, so it fails closed.

**Every new `def get_*` / `def create_*` in `erpnext_ui/api.py` must carry
`@frappe.whitelist(allow_guest=False)`.** A rules-suite assertion parses the
file and fails the build if one does not. This is not belt-and-braces: all three
stock-balance endpoints shipped without it and every call returned *"is not
whitelisted"*, while both suites stayed green — the store suite stubs `fetch` to
throw and never calls an endpoint, so **nothing in the harness can catch it**.
Don't satisfy the guard by renaming the function or by widening it to all public
functions: `has_app_permission` and `boot_session` are called by a boot hook and
legitimately have no decorator.

**When you change `lib/stockBalance.js`, `lib/docTransition.js`, `lib/leaveApproval.js`,
`lib/profileFlags.js`, `LinkField/searchTerm.js`, `config/storePurposes.js`,
`lib/receiptConversion.js`, `lib/qualityResponse.js`, `lib/inspectionProgress.js`,
`lib/inspectionPaper.js`, `lib/inspectionTypes.js`, `lib/inspectionDraft.js` or
`lib/qualityParameterGroup.js`, add a case to `.smoke-tmp/rules.jsx`.** Those files encode ERPNext invariants
that fail *silently* in the browser, so the assertions are the only guard.
`storePurposes.js` in particular guards doctype strings that ERPNext rejects
outright, and that a wrong value surfaces as a bare `417` with no field name.

---

## 2. The build-artifact rule

`npm run build` writes **directly into `erpnext_ui/public/erp_ui/`** with
`manifest: true`, and **that output is committed to git**.

Both mount paths resolve the hashed bundle through
`public/erp_ui/.vite/manifest.json` under key `"src/main.jsx"`
(`www/addsol_ui.py:15-23`, `addsol_erpnext_ui/page/addsol_ui/addsol_ui.js:6-15`).

**A frontend change is not finished until you have rebuilt and committed
`erpnext_ui/public/erp_ui/`.** Otherwise the deployed app serves stale code with
no error anywhere.

---

## 3. Invariants — do not break these

Each exists because of a specific Frappe footgun. All ten fail *silently*.

1. **Never `POST` to update a document.** `POST /resource/<dt>/<name>` routes to
   `execute_doc_method` and raises `KeyError: 'run_method'`. Use `PUT`.
   (`useStockEntry.js:343-345` is the one deliberate exception — it supplies
   `{run_method:"submit"}`.) Route all saves through `lib/docTransition.js`.

2. **A Workflow doctype never offers the plain Submit.** `validate_workflow` only
   compares `workflow_state` before/after, so a plain submit lands at
   `docstatus=1` while still in the first state — the approval step is skipped
   with no error. Use `apply_workflow`.

3. **Never request `workflow_state` without validating the doctype meta first.**
   The field only exists once a Workflow is configured; requesting it otherwise
   fails the *entire* query. Use `lib/approvalMeta.js`.

   **And that meta may not come from `resource/DocType/<dt>`**, which is the
   trap that cost a whole debugging round: that endpoint returns the DocType's
   `tabDocField` rows, while a Workflow's state column is a **Custom Field**
   created by `Workflow.on_update`. `frappe.get_meta()` sees it; REST does not.
   Validating against REST therefore always concludes "absent", drops the
   column, and the badge silently falls back to ERPNext's `status` — "Draft"
   for a document sitting in "Waiting For Approval", with every suite green.
   `lib/approvalMeta.js:getWorkflowMeta` asks
   `api.py:get_doctype_workflow_meta`, which also knows the column is not
   always called `workflow_state` (the IMS workflows use `status` /
   `compliance_status`) and only names it after `get_meta(doctype).get_field()`
   confirms it exists. `hasWorkflow` is the server's verdict, never
   `fieldSet.has("workflow_state")`: an inactive Workflow leaves its Custom
   Field behind, and inferring a live workflow from it hides the plain Submit.

   **The same reply carries the queue state NAMES, and the counts must come from
   the server too.** "Waiting for approval" is not a schema value; it is whatever
   the Workflow calls that state (`Waiting For Approval` on Quotation, `Pending
   Leave Approver`/`Pending HR Approval` on leave). The Home card and the hub
   tile each asked for `status == "Pending"` — a value none of these doctypes
   has — so both read zero while documents waited. `get_doctype_workflow_meta`
   returns `pending_states`/`approved_states` from `_workflow_queues`, and
   `api.py:get_approval_queues` counts from the same helper, so the card, the
   tile and `ApprovalListPage.getBaseFilters` (which filters to
   `meta.pendingStates`) cannot disagree. `docstatus = 2` is excluded on both
   sides: a cancelled document keeps its workflow state.

4. **Probe failure ⇒ "no workflow", never the reverse.** A permission or network
   blip must never block a user's submit.

5. **Leave Application inverts the normal flow.** HRMS `on_submit` refuses
   `status` of `Open`/`Cancelled`. Without a Workflow, only the **exact named
   `leave_approver`** may set it. See `lib/leaveApproval.js`.

6. **Unsaved changes hide every forward action.** Submit, transitions and leave
   Approve/Reject all act on the *stored* document, so all require `!dirty`.

7. **Fail closed, never open.** `RoleContext`'s default *and* its error path grant
   only `public: true` modules (ESS alone). `_can_read` in `api.py` returns `False`
   on any exception. Route guards return `null` while loading. The previous
   `["*"]` fallback handed every user the Approvals hub.

8. **The server is the only security boundary.** All client gating is
   visibility/UX. Never move an approval-doctype list, report key, or employee
   identity into JavaScript where a caller could edit it:
   - doctypes whose existence is disclosed live in `erpnext_ui/api.py:9-29`
   - the ESS employee is derived from `frappe.session.user` — **no `employee`
     parameter on any `ui_documents.py` endpoint**

9. **`onChange` on a `LinkField` fires only on commit** (pick / clear /
   blur-with-exact-match), never per keystroke. Per-keystroke firing ran chained
   effects on every character of an employee code and left partial text in the
   document.

10. **Preserve document order and names you don't understand.**
    - Workflow **state order is load-bearing** — `states[0]` is the entry state
      for every new document.
    - Workflow **transition order is preserved** from the Workflow document.
      Do not re-sort; "reject before approve" hardcodes semantics that belong to
      the workflow.
    - Duplicate `Workflow State` rows are **inert** (Frappe takes `state_row[0]`)
      and several are kept deliberately as documentation. Don't "clean them up".
    - Unknown workflow **action names render verbatim**. Only known verbs get an
      i18n key, so admin-authored (possibly Arabic) actions aren't mistranslated.

11. **Never hardcode an ERPNext doctype value in the Store module — in code
    *or* in a URL.** Read it from `src/config/storePurposes.js`. Two of the old
    Material Request tiles sent `"Transfer"` and `"Material Receipt"`, neither of
    which is a valid `material_request_type` — ERPNext rejects both with a bare
    HTTP 417 and no field name. Store routes now carry a *purpose key*
    (`/store/material-request/purpose/:purpose`), never a doctype value, so the
    URL cannot smuggle an invalid one either. `MEMORY.md` §9.12 has the table.

12. **Never send `purpose` on a Stock Entry.** It is `hidden`, `read_only` and
    derived from `stock_entry_type.purpose` by server-side `fetch_from`, so
    `set_fetch_from_value` overwrites anything you post. Send
    `stock_entry_type` — it is a **Link to the `Stock Entry Type` doctype**,
    not a Select.

13. **Never re-derive outstanding quantity.** Outstanding is
    `stock_qty - ordered_qty` on the Material Request Item. `received_qty` is
    Purchase-flow only and stays `0` for Stock-Entry-backed requests. Let
    ERPNext own it — use `material_request.make_stock_entry` rather than
    hand-rolling the linkage, and let the `Stock Entry` `on_submit` hook
    maintain `ordered_qty`.

14. **Don't try to filter a parent list by a child-table field from the
    browser.** `get_filter` resolves `items.project` against the *parent* meta
    and `prepare_filter_condition` then appends the child table with **no
    join** — a cross join. An indent with three items on one project comes back
    three times and paginates wrongly. Anything like this belongs in
    `api.py` behind an EXISTS-equivalent. `MEMORY.md` §3.7.

15. **Don't add a drill-down level to reach an action.** The Store dashboard is
    where you act: a purpose card opens its form directly. A read-only list is a
    separate header action, not the card body — putting "browse" on the card
    click makes a read action look like a create action. Same rule, two
    corollaries: don't register a route you can't navigate to from anywhere
    (unreachable UI), and don't give a purpose card a `createRoute` — the
    `createTileNav` handler derives a doctype from the route's last segment,
    which stops working once the route is a form URL.

16. **An `ActionTile`/`titleKey` must point at a *string*.** `store.tiles.*` are
    `{title, description}` objects, so the key needs `.title`. Miss it and
    i18next returns an object; React renders
    `key '…' returned an object instead of string` **as the tile's title**. A
    dictionary-walk audit will not catch it — the key genuinely exists — only
    rendering will. `.smoke-tmp/storecheck.jsx` asserts it across the Store
    surfaces for that reason; run it after touching any `titleKey`.

17. **Never hand-roll a PO→document mapping.** ERPNext's whitelisted mappers
    (`purchase_order.make_purchase_receipt`, `material_request.make_stock_entry`)
    already set the linkage fields, the outstanding quantity, the conversion
    factor and the rate, and they validate the source document first. Rebuilding
    that mapping is how linkage fields get forgotten, which silently stops the
    source document's progress from updating. Call the mapper and adjust only
    what the user actually changed.

18. **On a PO-linked Purchase Receipt row, item/project/UOM are locked — but
    `conversion_factor` is free, and rate is *not*.** ERPNext's
    `validate_with_previous_doc` (`purchase_receipt.py:313-318`) compares only
    `project`, `uom` and `item_code`; a mismatch throws *"Incorrect value in
    row N: UOM must be equal to 'Kg'"*, so a picker for those three can only
    produce a save failure. Two things this note used to get wrong, both of
    which cost real work:
    - `conversion_factor` is **not** in that comparison list at all — not
      "excluded when `is_return`", simply never compared
      (`transaction_base.py:125-127` iterates `compare_fields` only). It is
      constrained by two *other* rules instead: `stock_qty = qty *
      conversion_factor` (`buying_controller.py:517`), and if `uom == stock_uom`
      ERPNext force-resets it to 1.0 (`stock_controller.py:110-116`). That is
      exactly why a measured total is offered only when the two differ. **Never
      read the factor from item master** — on a weighed receipt it is a
      measurement that changes every delivery, and the nominal figure books the
      wrong stock while looking like a clean save. See `lib/receiptConversion.js`.
    - Rate is compared whenever `Buying Settings.maintain_same_rate` is on
      (action `"Stop"`), throwing on a ≥0.01 difference unless the user holds
      `role_to_override_stop_action` (`transaction_base.py:165-172`). That is
      enabled with no override role on QA, so an editable rate there is a
      guaranteed save failure. Read the setting at runtime; fail closed to
      read-only.

---

## 4. Conventions

**Python** — `ruff`, `line-length 110`, `target py310`, **`indent-style = "tab"`**,
double quotes. Match the surrounding file; most use tabs.

**JavaScript** — follow the file you're in. New code: double quotes, `const`,
arrow functions, named exports for shared helpers.

**Comments** — this codebase uses comments unusually well: they explain *why* a
non-obvious decision was made and what footgun it avoids, with a `file:line`
reference to the upstream Frappe source. **Keep that standard.** When you fix
something, add a comment recording the trap. Don't add comments restating what
the code does, and don't delete a comment that encodes a rationale without
replacing it with the new rationale.

**No new dependencies** without asking.

**UI consistency** — every new or changed screen follows the design language in
`docs/UI_DESIGN_REVIEW.md`. Checklist before landing UI work:

1. Radius: surfaces sharp (`rounded-none`), controls `rounded-lg`, badges pill —
   no new radius values.
2. Elevation/shadow from tokens (`--shadow-soft`/`--shadow-strong`), never a
   literal `shadow-[…]` utility.
3. Status colors from `components/List/statusTones.js` + `--bs-*` tokens —
   **no raw Tailwind palette classes** (`amber-*`, `emerald-*`, `red-*`, …);
   they bypass brand-color theming.
4. Buttons via `ui/button` (or `lib/mapVariant.js` for legacy `btn-*` keys) —
   no hand-rolled `<button>` styling.
5. Cards use the shared surface (`rounded-none bg-card ring-1 ring-foreground/10`);
   tables use `ui/table` / `List/DataTable`.
6. Page container from the three tiers (1600 / 1100 / `max-w-5xl`) with uniform
   top padding; section headings via `components/Section.jsx` only.
7. Every data surface has loading (skeleton), error + Retry, and empty-with-CTA;
   every async button has busy/disabled. Never render a blank body on failure.
8. All new strings added to **all three** locales; motion respects
   `prefers-reduced-motion`.

---

## 5. Adding things

### A doctype to a hub
1. Add an entry to `src/config/doctypes.js` — `titleField`/`subtitleField`/
   `metaField`/`statusField`, `searchFields`. Set `nativeForm: true` if it should
   open ERPNext desk in a new tab; `readOnly: true` for print-preview-only.
2. Add a tile to the hub's `index.jsx` if it needs discoverability.
3. Register the route trio `/:hub/:doctype`, `/new`, `/:name` — already present
   per hub in `App.jsx`.

⚠️ `GenericList` does **not** meta-validate its field list. A config field the
doctype lacks fails the whole query.

### A module
Add to `MODULE_ACCESS` in `config/moduleAccess.js`. If it should be gated on real
doctype read permission rather than role names, add `gatedBy` and extend
`SPA_APPROVAL_DOCTYPES`/`SPA_REPORT_DOCTYPES` in `api.py` — **server-side**.

### A backend endpoint
`erpnext_ui/api.py` or `erpnext_ui/ui_documents.py`. State the permission model
in the docstring and **fail closed** on any exception path. Add to the
`@frappe.whitelist` inventory in `MEMORY.md` §3.2 and §3.5.

### An i18n string
`src/i18n/locales/{en,hi,ar}/<namespace>.json`. **All three languages** must get
the key — they currently have identical namespace structure. Namespaces are one
JSON pair per module so parallel work never collides on `translation.json`.

---

## 6. Traps

- **`window.mountErpUI` is a contract.** `main.jsx:70-72` assigns it;
  `addsol_ui.js:25-32` calls it in a script's `onload`. Renaming either side
  breaks desk embedding — the desk page renders an empty shell with no React
  error.

- **HashRouter means every URL is typeable.** Hiding a nav item is not access
  control. Any new sensitive route needs a `Require*Access` guard, not just a
  hidden tile. Also block *unlisted* doctypes — see
  `RequireApprovalDoctypeAccess.jsx`.

- **`required_apps = []` but the SPA hard-depends on `hrms` and `shopfloor`.**
  `hrms` calls fail safe; **`shopfloor.api.stock_entry.get_bulk_valuation` does
  not** — it throws on a site without that app. Don't add a fourth unguarded
  cross-app call.

- **The `docRef` pattern is not a bug.** Toolbar handlers are registered in an
  effect that deliberately does not depend on `doc`; handlers must read through
  `docRef.current` or they close over a stale document and discard edits.

- **`dirty` is event-based, never diff-based.** Only `updateField`/
  `updateFieldObject` set it. Effects also write to `doc` (employee scope
  defaults, auto-selected approvers, server-calculated totals) and those are not
  edits. Diffing would leave Submit permanently hidden on a fresh form.

- **`.env.development` contains live Frappe API tokens in plaintext.** It is
  git-ignored — keep it that way. Never move a token into a tracked file.

- **`frontend/SUMMARY.md` and `frontend/CRUD_FUNCTIONALITY.md` are stale** and
  contradict the code (they claim "i18n: None" and "no Tailwind"). `MEMORY.md`
  supersedes both. `frontend/README.md` is untouched Vite boilerplate.

- **Known bugs are catalogued in `MEMORY.md` §9** (unregistered routes, the QC
  "Submit" that just saves, `ExpenseClaimList` reading `status` instead of
  `approval_status`, and ~10 more). Check there before assuming something is
  newly broken — and update it when you fix one.

- **Don't "tidy" the inert duplicate `Workflow State` rows or the dead code**
  without checking `MEMORY.md` §9.7 — several are deliberate and documented
  in-code.


19. **Serial numbers on a weighed receipt count in STOCK UOM, never in
    pieces.** For a serialised item ERPNext builds one `Serial and Batch Entry`
    per serial (`qty` defaults to 1) and then asserts the bundle total equals the
    Stock Ledger Entry's `actual_qty` — which is in stock UOM
    (`erpnext/stock/serial_batch_bundle.py`); `get_valid_serial_nos` in
    `erpnext/stock/utils.py` throws when the count does not match. So a
    Kg-stocked item takes **one serial per Kg**: 10 Nos weighing 12.5 Kg would
    need 12.5 serials and the save fails with *"Total qty … is not equal to
    Actual Qty"*, which never mentions serials. Two consequences:
    - a serialised line needs a **whole `stock_qty`** even when the UOM permits
      fractions — no `must_be_whole_number` flag expresses this, so
      `validateSerials` carries a separate gate and reports it *before* the count
      gate;
    - the serial count is `stock_qty`, not `qty`.

    Per-serial weight and price are **derived, never stored**: `Serial No`,
    `Serial and Batch Bundle` and `Serial and Batch Entry` have no weight field,
    and `incoming_rate` / `Serial No.purchase_rate` are `read_only`/`no_copy`.
    With `serial_no_series` on the Item nothing has to be typed; batches work the
    same via `create_new_batch` + `batch_number_series`. `get_item_uom_options`
    returns all five flags, and the suite asserts that contract — the JS rules
    are inert without them.

20. **Partial receipt is expected, and one line carries exactly one factor.** A PO
line arrives holding the FULL outstanding quantity, which reads as "you must
receive all of it". Under-receipt is legal and ordinary — ERPNext's
`status_updater` writes `received_qty` back against the ordered `qty`, with
`overflow_type: "receipt"` governing only OVER-receipt — so the quantity field
states what is outstanding rather than leaving the user to guess.

Receiving 1 of 10 takes the ordered rate (1000 Kg). If that one sheet weighs
1200, the factor becomes 1200 **for that line only**. Sheets of differing
weights on one line collapse to an average, and that is not a correctness loss:
`qty * factor` reproduces the weight the user typed either way.

What a single factor *cannot* catch is a slip — the whole delivery's weight
typed onto one sheet's line — which books silently and correctly for the wrong
quantity. `conversionDriftSuspicious` warns at ≥2× (or ≤0.5×) the ordered rate.
Use `>=`, not `>`: a clean doubling is the most likely slip and sits exactly on
the boundary.

**The purchase order's `conversion_factor` is a valid default — never discard
it.** `make_purchase_receipt` already returns the PO line's factor, and
`validate_with_previous_doc` never compares `conversion_factor`, so it is free
to set and correct as ordered. The form built every picked row with a hardcoded
`conversion_factor: 1` while *keeping* the PO's `stock_qty`, leaving the row
self-contradictory — and since the server recomputes
`stock_qty = qty * conversion_factor` (`buying_controller.py:517`), a delivery
nobody could weigh booked 10 Kg instead of 10,000 Kg **with no error anywhere**.
The escape from that was to make `measured_total` mandatory, which blocked any
unweighed delivery outright. The correct answer is the opposite: book on the
ordered rate, treat a weight as an override, and show which basis is live.

- `conversion_source` is recorded on the row (`purchase_order` / `measured` /
  `default`). A **magnitude test is not enough** — `1 Nos = 1 Kg` is a real rate
  for a light item, so "is it 1?" cannot mean "is it missing?".
- `validateLineRow` requires the weight **only** when no usable factor exists.
  With a PO factor, a blank weight is legitimate.
- `applyQuantity` exists because a quantity edit is its own path: without it,
  10 → 12 Nos still posts the old 10 × 1000.
- A PO factor of **0** must be rejected, not accepted as truthy —
  `TEST-KG-NOS` carries `0.0` on its Nos row precisely because the real factor
  is a measurement.

**The Nos↔Kg (or Nos↔Ltr) conversion is shown, not just stored.** On a
    weighed receipt the user counts pieces while the item is stocked by weight.
    ERPNext relates them with `stock_qty = qty * conversion_factor`, and
    `conversion_factor` is the one field `validate_with_previous_doc` never
    compares — so it is ours to derive and the user must see it.
    `conversionPreview()` renders "1 Nos = 2.54 Kg" as soon as the units differ,
    before any weight is typed. Two traps it exists to prevent:
    - **`Number.isFinite(Number(x))` does not detect a missing value.**
      `Number(null)` is `0`, and `0` is finite, so that guard reported
      `perUnit: 0` and rendered "1 Nos = 0 Kg". Test `x == null` first.
    - **Never hardcode the stock unit.** The target is `info.stock_uom` and may
      be Kg, Ltr or anything else; the suite asserts both.

    The received UOM stays locked on a PO row — `uom` **is** in
    `compare_fields` (`purchase_receipt.py:315`) — so a UOM selector there would
    only offer a choice ERPNext rejects at save. The lock hint says so, and that
    the fix is to raise the PO in the unit you want to count in.

21. **A doctype whose name IS a field cannot be edited — it can only be
    renamed.** `Quality Inspection Parameter Group` declares one field,
    `group_name`, and `"autoname": "field:group_name"`, so `name === group_name`.
    Frappe then overwrites the field with the stored name on **every** save:
    `frappe/model/base_document.py:1027-1033` (`_sync_autoname_field`, called
    from `_validate_data_fields` inside `validate()`) does
    `self.set(fieldname, self.name)`.

    A `PUT /resource/<dt>/<name>` carrying an edited `group_name` therefore
    answers **200 "saved" and keeps the old value**. The edit is discarded
    with a green toast — no error, no log line, nothing.

    So the name is rendered **read-only** and changed through a RENAME:
    `frappe.client.rename_doc` (`frappe/client.py:266-273`) takes `doctype` /
    `old_name` / `new_name`. **Not** `old` / `new` — those are the internal
    `frappe.model.rename_doc.rename_doc` spellings, and sending them to the
    whitelisted wrapper sends `old=None` and returns a `TypeError` about
    missing arguments instead of a rename. Frappe rewrites every Link that
    pointed at the old name (`frappe/model/rename_doc.py:169-170`,
    `update_link_field_values`), so a rename cannot orphan a reference.

    Deleting a document that is still linked is refused by Frappe
    (`check_if_doc_is_linked` → `LinkExistsError`), so **count the references
    first and disable Delete** rather than offering a button that can only
    fail — the same rule `resolveDocstatusActions` follows for a submitted
    document. A count that could not be established is **"in use"**: fail
    closed. See `lib/qualityParameterGroup.js` and the 33 assertions in
    `.smoke-tmp/rules.jsx`.

22. **A React `key` must not change when the row's own editable value
    changes.** A key that differs between two renders makes React **unmount
    the old element and mount a new one**. When the row contains an `<input>`
    the user is typing into, the DOM node — and the caret with it — is
    destroyed and rebuilt on every keystroke. The symptom is a field that
    takes the first character and then loses focus, so the rest of the word
    never arrives: it reads as a frozen field, not as a remount.

    `pages/Quality/components/ResponseConfigEditor.jsx` had exactly this: the
    choice rows were keyed `` `${index}-${choice.value}` ``, and
    `choice.value` is the field that row's own input writes to. Every
    character changed the key, so every character remounted the row.

    The dangerous shape is a key that mixes the row's **index** with the
    value its input writes to — it *looks* stable because it carries the
    index, which is why it survived review. A key built only from a dropdown
    option's value (`key={opt.value}`) is a different thing: the option list
    is replaced wholesale on selection and no text is typed into it.

    Key an editable row by its **index**. Rows here are only appended and
    deleted, never reordered or filtered, and the children are controlled and
    stateless, so nothing is carried across rows — and React reuses the DOM
    nodes on delete, so that does not remount either. The rules suite scans
    `src/` for the index-plus-value shape and fails the build on one.
