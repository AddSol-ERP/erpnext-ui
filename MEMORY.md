# MEMORY.md — How `erpnext_ui` Actually Works

Durable reference for this codebase. Written 2026-10-13.
Every non-obvious claim carries a `file:line` citation — verify before trusting.

> **This file supersedes** `erpnext_ui/frontend/SUMMARY.md` and
> `erpnext_ui/frontend/CRUD_FUNCTIONALITY.md`, both of which are badly stale
> (they claim "i18n: None" and "no Tailwind"; the app has 3 locales and Tailwind 4;
> they also list three components that do not exist).

**For how to build, test and safely change this repo → read `AGENTS.md`.**

---

## 1. What this app is

A Frappe v15 app (`erpnext_ui`, "Addsol Erpnext UI") containing a **React 19 SPA
alongside Frappe Desk for operational users**. It is a shell over stock
ERPNext/HRMS doctypes, plus the Planning module’s costing and schedule DocTypes,
other UI-owned DocTypes, seeded Workflows, and print formats.

The mechanism is `boot_session` (`erpnext_ui/api.py:103-122`): every non-Administrator
user gets `home_page = "/addsol_ui"`, so they land in the SPA after login. Escape
hatch: the navbar button injected by `public/js/addsol_ui_nav.js`, and a
"Back to ERPNext" action in the user menu.

`required_apps = []` (`hooks.py:11`) — but the SPA **hard-depends on `hrms`** and
on **`shopfloor`** at runtime (see §9.5). That is a real, undeclared dependency.

### 1.1 Two mount paths, one bundle

| Path | Controller | Mount node | Mechanism |
|---|---|---|---|
| `/app/addsol-ui` (desk Page) | `addsol_erpnext_ui/page/addsol_ui/addsol_ui.js` | `#react-root` | injects `<script>`, waits for `window.mountErpUI` |
| `/addsol_ui` (standalone www) | `www/addsol_ui.py` + `.html` | `#root` | Jinja-rendered `<script type="module">` |

Both resolve the hashed bundle through **`public/erp_ui/.vite/manifest.json`**,
key `"src/main.jsx"` (`www/addsol_ui.py:15-23`, `addsol_ui.js:6-15`).

**`window.mountErpUI` is a contract.** `main.jsx:70-72` assigns it;
`addsol_ui.js:25-32` calls it in the script's `onload`. Renaming or removing
either side silently breaks desk embedding — the desk page renders an empty shell
with no console error from React.

`addsol_ui.js:62-85` additionally hides `.navbar`, `.page-head` etc. so the SPA
fills the viewport.

---

## 2. Repository layout

```
erpnext_ui/                          # the Frappe app
├── hooks.py                         # UI, Planning and ERPNext integration hooks (§3.1)
├── api.py                    (782)  # 6 whitelisted endpoints + 2 hook callbacks
├── ui_documents.py           (495)  # 4 ESS document endpoints
├── setup/workflows.py        (601)  # after_migrate workflow seeder (§3.4)
├── planning_api/                    # PreDesign and operation costing APIs
├── planning_events/                 # costing links and operation snapshots
├── planning_setup.py                # Planning fields and defaults
├── addsol_sales_costing/             # DocTypes, reports, workspace and manual
├── patches.txt                         # [post_model_sync] patches
├── patches/v1_0/create_salary_slip_print_format.py
├── www/addsol_ui.{py,html}            # standalone SPA page
├── addsol_erpnext_ui/page/addsol_ui/  # SPA desk Page
├── templates/print_formats/salary_slip.html
├── public/js/addsol_ui_nav.js         # desk navbar button + home tile
├── public/erp_ui/                     # BUILT, GIT-TRACKED SPA output
├── frontend/                          # Vite/React source
└── erp_chatos/{PLAN,FUNCTIONALITY}.md # planning docs only, no code
```

No app-level `uninstall.py` or `utils/`. `hooks.py` references
`erpnext_ui.utils.*` inside commented-out examples — do not uncomment them.

### 2.1 Frontend source tree

```
frontend/src/
├── main.jsx                  provider tree + both mount paths
├── App.jsx                   HashRouter, ~50 routes
├── services/api.jsx          the ONLY HTTP layer
├── config/{moduleAccess,doctypes,topBar}.js
├── context/{Role,Toast,Header}Context.jsx
├── lib/                      13 domain-rule modules  ← read these first
├── hooks/                    useDocStatus, useListPagination, use-mobile
├── i18n/                     en/hi/ar × 7 namespaces = 21 JSON files
├── layout/{AppShell,MainLayout}.jsx
├── components/               GenericList, GenericForm, Approval, StockEntry,
│                             ChildTable, LinkField, PrintPreview, ui/ (shadcn)
├── pages/                    Dashboard, ESS, requests, Reports, Store,
│                             Production, Quality, HR, Sales, Purchase
└── utils/                    theme, getUser, monthlyAttendance, (+2 dead)
```

### 2.2 Stack

React 19.2 · Vite 8 (`base: /assets/erpnext_ui/erp_ui/`, `outDir: ../public/erp_ui`,
`manifest: true`) · react-router-dom 7 **HashRouter** · Tailwind 4 + shadcn/ui ·
react-i18next · recharts (lazy-loaded) · sonner toasts.

`npm run build` writes **directly into `erpnext_ui/public/erp_ui/`**, and that
output **is committed to git**. A frontend change is not finished until the
rebuild is committed, or both mount paths serve stale code.

---

## 3. Backend

### 3.1 Live hooks (`hooks.py`)

| Hook | Line | Effect |
|---|---|---|
| `add_to_apps_screen` | `:14-22` | Addsol UI tile → `/addsol_ui`, logo `/assets/erpnext_ui/erp_ui/logo.png`, `has_permission: erpnext_ui.api.has_app_permission` |
| `boot_session` | `:25` | `erpnext_ui.api.boot_session` → forces `home_page` |
| `app_include_js` | `:32` | injects `addsol_ui_nav.js` on **every desk page** |
| `doctype_js` | `:49` | injects `supplier_quotation_desk.js` on the Supplier Quotation form |
| `override_doctype_class` | current | `NotificationWithTodos` preserves Frappe's Notification send path and adds opt-in ToDo creation after a rule matches; the app's existing doctype overrides are in the same hook |
| `after_migrate` | current | ToDo FYI and Notification-to-ToDo Custom Fields, workflows, attachment settings, supplier quotation settings, quality inspection settings |

Note `after_migrate`, **not `after_install`**: a fresh `bench install-app` seeds
no workflows; the first `bench migrate` does.

### 3.2 `api.py` — the complete endpoint surface

Related authenticated endpoints in `visibility.py` include `receipt_projects(lines)` for ordered item-level project titles and `inspections(filters, or_filters, limit_start, limit_page_length)` for reference-aware Quality Inspection paging. Both restrict linked lookups to readable parents.

The receipt tray, picker and To Receive queue share the same display lookup. A missing receipt line project falls back to its own PO header, then an unambiguous project among that order’s lines and readable Material Requests. Exact child links remain available for mixed historical orders. Never write these display values back to receipt rows.

Quality Inspection setup reuses existing certificate and heat number fields or adds optional Data fields `custom_mtc_no` and `custom_heat_no` during migration. Their catalog `trace_key` controls localized labels and ordering immediately after Sample Size. Submitted inspections use the same read-only field rendering as other configured fields.

**5 functions decorated `@frappe.whitelist`; 3 use the bare decorator, which
defaults to `allow_guest=True`.** That is deliberate for the read-only report
endpoints but means they are reachable pre-login; `_get_scope()` collapses to
"my own record only" for a Guest session, so no data leaks.

| Endpoint | Line | Notes |
|---|---|---|
| `get_ui_access()` | `:45-73` | **The security boundary.** Returns only booleans: `{approvals:{dt:bool}, reports:{key:bool}}`. Never role names or doctype metadata. |
| `get_current_user()` | `:83-100` | `{user, roles}`, filters out `"All"`/`"Guest"` (`:98`) |
| `get_my_open_todos()` | new | Open ToDos assigned to `frappe.session.user`, split by `ToDo.custom_for_information_only` into Action Needed / For Information; returns each task's color for its home-card accent, blank flags count as Action Needed, and accepts no user parameter. The custom Check field is created and old NULL values are normalized by `setup.todo.setup_todo_fields` after migrate. |
| `get_csrf_token()` | `:125-143` | The SPA is static assets and never evaluates desk's boot script, so `frappe.csrf_token` doesn't exist client-side. Without this, **every write fails** `CSRFTokenError`. |
| `get_default_company_currency()` | `:728-748` | Returns the session user's default Company's currency after checking read permission; used to default new PreDesign Cost estimates. |
| `get_session_company()` | `:751-771` | Returns the session user's default Company after checking read permission; used to default new Operation Schedule Plans. |
| `leave_balance_report(...)` | `:361-492` | ⚠️ bare whitelist (guest-reachable) |
| `leave_balance_employees(...)` | `:495-533` | ⚠️ bare whitelist |
| `monthly_attendance(...)` | `:607-782` | ⚠️ bare whitelist |
| **`get_project_items(...)`** | `:829-1000` | Store: Project → BOM → items. See §3.7. |
| **`get_indent_queue(...)`** | `:1003-1180` | Store: the storekeeper's worklist. See §3.7. |
| `has_app_permission()` | `:76-80` | hook, returns `True` |
| **`has_doctype_workflow(doctype)`** | `:618` | Whether an **active** Workflow exists. The probe `docTransition.hasConfiguredWorkflow` reads it. |
| **`get_doctype_workflow_meta(doctype)`** | `:724` | `{has_workflow, fieldname, pending_states, approved_states}` — the column the Workflow actually advances **and** the state names that form its queues. The **only** reliable source: `resource/DocType/<dt>` cannot report the column (Custom Field). See §8.3. |
| **`get_approval_queues()`** | `:769` | Pending/approved counts for every `SPA_APPROVAL_DOCTYPES` entry the caller may read. One request; `_workflow_queues` backs it **and** the per-DocType meta, so the Home card, the hub tile and the list's base filter cannot disagree. `docstatus = 2` is excluded on both sides. |
| **`get_custom_report_data(report_key, filters=None)`** | `:2526` | Runs a Script Report that lives in ANOTHER app. Takes a **key**, never a report name. See §3.8. |
| **`get_pending_inspection_items(warehouse=None, item_code=None, batch_no=None, serial_no=None, start=0, limit=50, as_of_date=None)`** | new | Store: pending-QC stock, split/filterable by serial and batch. See §3.9. |
| `boot_session(bootinfo)` | `:103-122` | hook |

#### Notification-generated ToDos

The stock `Notification` doctype still owns event, condition, channel and recipient delivery. The custom fields installed by `setup.notification_todos.setup_notification_todo_fields` add an optional To-Do action: a Jinja description, assignee selected as one User / a User Link field on the triggering document / all enabled users with a Role, optional date field plus day offset, priority, color, and FYI flag. `NotificationWithTodos` subclasses Frappe's v15 controller and calls the core `send()` first; it creates the task only after Frappe has matched the notification event and condition, preserving all standard channels.

Each generated ToDo references the triggering document and records the Notification name. `custom_notification_task_key` is a unique hash of Notification + source document + assignee, so repeated Save/Value Change triggers refresh the same open task rather than multiplying rows. Closed/Cancelled generated tasks remain terminal and are not recreated by later saves. Task-creation exceptions are logged and do not block the source document save. There is no new DocType and no modification to Frappe's source files.

Before each task is created or refreshed, `NotificationWithTodos.assignee_can_read_source` calls `frappe.has_permission(doc=source, ptype="read", user=assignee)`. A false result skips that assignee and writes an Error Log entry with the Notification, assignee, and source document for Administrator review; permission-check exceptions also fail closed and are logged. Role-based assignment therefore creates tasks only for users who can read that particular triggering document. The check runs before the idempotent upsert, so a later event cannot refresh a task after the assignee has lost access.

This is an event-time gate; it does not proactively revisit every generated ToDo when a user's document permissions change. Existing generated tasks may need explicit remediation if their assignee's access is later revoked.

**50 functions decorated `@frappe.whitelist`; 3 use the bare decorator, which
defaults to `allow_guest=True`.** That is deliberate for the read-only report
endpoints but means they are reachable pre-login; `_get_scope()` collapses to
"my own record only" for a Guest session, so no data leaks. (Counted by parsing
`api.py`; the table below is a summary and is not exhaustive — see §15 for the
Stock Balance group added later.)

Note `api.py:1-2` now imports `flt`/`cint` from `frappe.utils`. **`frappe.flt` does not exist** — `frappe/__init__.py` re-exports only `get_traceback` from utils, so the explicit import is required.

`_can_read(doctype)` (`:32-42`) **fails closed**: any exception → `False`. This
matters — `SPA_APPROVAL_DOCTYPES` (`:9-15`) and `SPA_REPORT_DOCTYPES` (`:25-29`)
live **server-side deliberately** (`api.py:6-8`): the set of doctypes whose
existence gets disclosed must not be editable JavaScript.

#### eSSL attendance import (`erpnext_ui/essl_import.py`, 2026-11-13)

Fully owned by this app, including `essl_report.py` (binary `.xls` parser, `xlrd`)
and the React route `/hr/attendance-import`. No dependency on `aitspl_integration`.
Endpoints all use `@frappe.whitelist(allow_guest=False)`:

| Endpoint | Contract |
|---|---|
| `erpnext_ui.essl_import.access()` | Fail-closed `{allowed, can_submit}` for the tile and deep-link guard |
| `erpnext_ui.essl_import.preview(file_url, company, employee_map=None)` | Permission-checked file parsing, code/name suggestions, employee mapping, per-day actions |
| `erpnext_ui.essl_import.save_mappings(file_url, company, employee_map)` | POST; saves or clears reviewed mappings in private DefaultValue entries per company/code; rechecks employee scope |
| `erpnext_ui.essl_import.import_report(file_url, company, employee_map, submit_attendance=0)` | POST; enqueues the long-queue job; returns owner-checked status token |
| `erpnext_ui.essl_import.import_status(token)` | Only the initiating user can read cached progress/results |

Employee selections pass `_get_scope`, allowed departments, active/company filters
and Frappe's Employee read permissions. Writes also require Checkin/Attendance create
and reused-Checkin write permission. Active Attendance workflows disable direct
submission. Drafts remain the default. No shift selector or device-ID matching.
Invalid/missing punches skip the entire employee/day, including absence marking;
existing non-cancelled Attendance also skips the day. New/reused Checkins are linked
to Attendance and excluded from auto attendance. Each failed day rolls back together.

The old Desk Page is retained only as a redirect, now owned by `Addsol Erpnext UI`.
Mappings persist under the private DefaultValue parent `__erpnext_ui_essl_employee_mappings`,
not global/user defaults. Explicit saves and import confirmation persist selections;
preview never writes. Saved report names are checked before reuse and inaccessible or
inactive targets are not disclosed. UI panels are tabbed, searched and paginated
(8 mapping employees / 15 preview employees) with bounded scroll areas. Saved mappings remain visible and editable by default;
the preview has an explicit Edit employee mappings action. Attendance preview is an employee-by-day monthly matrix with
sticky employee column (logical `start-0` for RTL), sticky day headers and horizontal
day scrolling. Selecting a cell reveals punches/shift/notes without changing records.
Deployment and source/report semantics: `docs/essl-attendance-import.md`.

#### Project health cards and thresholds (`erpnext_ui/project_health.py`)

Project cards call `get_project_health(projects)` once for the visible page (at
most 20 names). The endpoint applies Project read permissions and returns only
traffic-light summaries. Cost and schedule values are computed only for the
existing Planning report roles. Cost compares the submitted PreDesign budget
against the larger of committed Purchase Order and actual Purchase Invoice
totals; those layers are never added together. Schedule compares the latest
planned finish with actual finish, or today while the project remains open, and
falls back to the Project due date if no operation plan is available. Quality
counts non-cancelled Quality Inspections directly linked to Project Work Orders
or their Job Cards; drafts are pending. Other inspection reference types are
outside this card summary.

`Project Health Settings` is a Single DocType. Its SPA page is guarded to System
Managers / Administrator, and both settings endpoints enforce the same server
gate. Cost warning/critical percentages, schedule warning/critical days, pending
inspection warning count, and rejected-inspection critical count are validated
by the DocType controller. Defaults are 5% / 10%, 1 / 8 days, and one pending /
one rejected inspection. `bench migrate` syncs the DocType and its after-migrate
hook seeds defaults without overwriting saved thresholds.

### 3.3 `_get_scope()` — the HR visibility model (`api.py:173-267`)

```
is_hr           = roles ∩ {HR Manager, HR User, Administrator}      (:3, :182)
is_hod          = Department.hod == user, or Department.hod == my_employee,
                   or Department.head_of_department == my_employee    (:201-235)
is_manager      = any Employee where reports_to == my_employee
                   and status == Active                               (:238-247)
can_view_others = is_hr or is_hod or is_manager                      (:249)
allowed_departments = None (all) | hod_departments | [my_department] (:251-258)
```

`Department.hod` / `.head_of_department` are probed with `get_meta().has_field()`
first (`:197-199`) because they are not present in every schema.

Consumers: `leave_balance_report`, `leave_balance_employees`, `monthly_attendance`
(all three do their own employee scoping from this one dict).

### 3.4 `setup/workflows.py` — all four seeded workflows

`create_workflow_if_missing(config)` (`:398-601`) step order — each step is a
silent-skip, and the whole workflow is skipped if any precondition fails:

1. DocType exists? (`:406-411`) — else warn + skip
2. Any Workflow already on this doctype? (`:417-431`) — else **skip; never modify**
3. Ensure Roles (`:437-475`) — collects `allow_edit` + `allowed`, inserts missing
   with `ignore_permissions=True`. Rationale `:447-463`: a site lacking the
   `"Leave Approver"` role previously got **no Leave workflow at all**, silently.
4. Ensure Workflow States (`:481-505`) — from `states[]` **and** `transitions[].state/next_state`
5. Ensure Workflow Action Masters (`:507-533`) — Frappe seeds only Approve/Reject/Review,
   so `Submit`, `Cancel`, `Resubmit`, `Verified` are created on demand
6. Insert Workflow (`:539-545`), append states (`:551-575`), append transitions
   (`:581-588`), commit (`:594-600`)

Rows set `state`+`doc_status` unconditionally but `allow_edit`/`update_field`/
`update_value` **conditionally** (`:570-575`) — unconditional assignment would
crash on omitted keys.

#### Workflow A — `Employee HR Approval` on Employee (`:22-115`)

5 states / 6 transitions. Employee is **not submittable**, so every state is
`doc_status: "0"` and approval lives purely in `workflow_state`.

| State | doc_status | allow_edit |
|---|---|---|
| Pending HR Approval *(x3, `:63-65`)* | 0 | HR User / HR Manager / Employee |
| Approved (`:66`) | 0 | HR Manager |
| Rejected (`:67`) | 0 | HR Manager |

| From | Action | To | allowed |
|---|---|---|---|
| Pending HR Approval | Approve | Approved | HR Manager (`:74`) |
| Pending HR Approval | Approve | Approved | HR User (`:80`) |
| Pending HR Approval | Reject | Rejected | HR Manager (`:86`) |
| Pending HR Approval | Reject | Rejected | HR User (`:92`) |
| Rejected | Resubmit | Pending HR Approval | HR Manager (`:102`) |
| Rejected | Resubmit | Pending HR Approval | HR User (`:108`) |

- **State row order is load-bearing** (`:59-62`): `validate_workflow` falls back to
  `states[0].state` when unset, so row 1 is the entry state for every new Employee.
- Rows 2–3 duplicate rows 1's state name and are **inert** (Frappe resolves
  `state_row = state_row[0]`). Kept deliberately.
- Duplicate transitions exist because `Workflow Transition.allowed` is a
  **single-role Link** (`:71-73`); `get_transitions` filters by the logged-in role,
  so each user only ever sees their own row.
- **⚠️ Docstring/code contradiction:** `:48-52` asserts `allow_edit` is
  "intentionally omitted… would make records read-only in ERPNext desk but not in
  this app", yet rows `:63-67` all set it. One of the two is stale. See §9.1.

#### Workflow B — `Leave Application Approval` (`:118-247`)

7 state rows / 7 transitions. Every state carries `update_field: "status"` —
**the workflow, not the form, owns `status`** (`:123-132`).

| State | doc_status | status → | allow_edit |
|---|---|---|---|
| Draft (`:134`) | 0 | Open | Employee |
| Pending Leave Approver (`:141`) | 0 | Open | Leave Approver |
| Pending HR Approval (`:148`) | 0 | Open | HR Manager |
| Approved (`:155`) | **1** | Approved | HR Manager |
| Rejected (`:162`) | **1** | Rejected | Leave Approver |
| Cancelled (`:173`) | 2 | Cancelled | Leave Approver |
| Cancelled (`:187`) | 2 | Cancelled | HR Manager — *inert duplicate, kept deliberately* (`:180-186`) |

| From | Action | To | allowed |
|---|---|---|---|
| Draft | Submit | Pending Leave Approver | Employee |
| Pending Leave Approver | Approve | Pending HR Approval | Leave Approver |
| Pending Leave Approver | Reject | Rejected | Leave Approver |
| Pending HR Approval | Approve | Approved | HR Manager |
| Pending HR Approval | Reject | Rejected | HR Manager |
| Approved | Cancel | Cancelled | HR Manager |
| Approved | Cancel | Cancelled | Leave Approver |

`Rejected` is `doc_status: 1` (`:164-167`) because HRMS only permits submission
when `status` is already Approved/Rejected — a draft Rejected would stay
resubmittable. Cancellation is workflow-owned (`:227-233`): once any transition
targets `doc_status "2"`, `can_cancel_document` returns False.

**There is no `Rejected → *` path on Leave Application.** A rejected leave is
terminal. (`Resubmit` exists only on Employee.)

#### Workflow C — `Attendance Request Approval` (`:250-333`)

6 states / 5 transitions. **No `update_field` anywhere** (`:255-258`) — Attendance
Request has no status column; the outcome is purely `workflow_state` + `docstatus`.

| State | doc_status | allow_edit |
|---|---|---|
| Draft (`:261`) | 0 | Employee |
| Pending Reporting Manager Approval | 0 | Leave Approver |
| Pending HR Approval | 0 | HR Manager |
| Approved | **1** | HR Manager |
| **Rejected** | **0** | HR Manager |
| Cancelled | 2 | HR Manager |

| From | Action | To | allowed |
|---|---|---|---|
| Draft | Submit | Pending Reporting Manager Approval | Employee |
| Pending Reporting Manager Approval | **Verified** | Pending HR Approval | Leave Approver |
| Pending HR Approval | Approve | Approved | HR Manager |
| Pending HR Approval | Reject | Rejected | HR Manager |
| Approved | Cancel | Cancelled | HR Manager |

`Rejected` is a **draft here** (`:281-282`) — unlike Leave/Expense the request
must stay correctable. But note there is **no transition out of `Rejected`**,
so it is stuck at docstatus 0 with no exit button. See §9.2.

#### Workflow D — `Expense Claim Approval` (`:336-395`)

4 states / 3 transitions. Outcome lives in **`approval_status`**, and **only
terminal states write it** (`:341-345`) so an in-review claim keeps ERPNext's
defaulted `"Draft"`.

| State | doc_status | approval_status → | allow_edit |
|---|---|---|---|
| Draft (`:348`) | 0 | — | Employee |
| Pending HR Approval | 0 | — | HR Manager |
| Approved (`:358`) | 1 | Approved | HR Manager |
| Rejected (`:364`) | 1 | Rejected | HR Manager |

| From | Action | To | allowed |
|---|---|---|---|
| Draft | Submit | Pending HR Approval | Employee |
| Pending HR Approval | Approve | Approved | HR Manager |
| Pending HR Approval | Reject | Rejected | HR Manager |

**No Cancel transition and no Cancelled state** for Expense Claim.

#### Seed inventory

- Workflows: 4
- Workflow States (7 unique): `Draft`, `Pending Leave Approver`,
  `Pending Reporting Manager Approval`, `Pending HR Approval`, `Approved`,
  `Rejected`, `Cancelled`
- Action Masters (6 unique): `Approve`, `Reject`, `Submit`, `Cancel`, `Resubmit`,
  `Verified`
- Roles (4 unique): `Employee`, `HR Manager`, `HR User`, `Leave Approver`
- Workflow Document Stages: **none** — never touched by this app

### 3.5 `ui_documents.py` — ESS identity documents

4 endpoints, all `allow_guest=False`:
`get_employee_document_types()` `:241`, `list_employee_documents()` `:263`,
`upload_employee_document(type_key)` `:286`, `delete_employee_document(file_name)` `:449`.

Design decisions worth preserving:

- **No endpoint takes an `employee` argument** (`:102-129`). The Employee is
  derived from `frappe.session.user`. Passing a name would only prove the record
  exists, not that the caller may read it — and employee codes are trivially
  guessable (`HR-EMP-00001`, …). Deriving it makes cross-employee access
  impossible by construction.
- **Type config is server-side** (`DOCUMENT_UPLOAD_CONFIG` `:34-85`) and shaped to
  mirror the intended `UI Document Type` DocType, so promoting it later is a
  one-file change. 8 types, all `max_size_mb: 5`.
- **`is_private = 1` is load-bearing** (`:342-344`): `File.has_permission` returns
  True for *any* non-private file to *any* authenticated user. These are Aadhaar /
  PAN / bank proofs.
- `file_doc.save(ignore_permissions=False)` (`:360`) — deliberately not ignoring
  permissions, so Frappe enforces write on the attached Employee.
- The `[TYPE_KEY]` filename prefix (`DOCUMENT_KEY_PATTERN` `:92`) is anchored at
  the start because user filenames may contain brackets (`tax[2024].pdf`).
  `generate_file_name` appends a hash to the *stem* on collision, leaving the
  prefix intact.
- `delete_employee_document` requires **both** that the File belongs to the
  caller's Employee **and** that it carries a known `[KEY]` (`:479-490`) —
  otherwise it's a generic "delete any File I can write" primitive.
- **`PENDING_APPROVAL_STATE` (`:19`) is written with `frappe.db.set_value`, not a
  document save** — deliberately. `validate_workflow` throws for any state change
  that isn't a reachable transition, and there is deliberately no
  `Approved → Pending` transition (adding one would let any employee move any
  Employee record). So it is a **state signal, not an audited transition**: it
  records no actor. `_set_pending_hr_approval` (`:183-217`) defensively verifies
  an active Employee Workflow declares the state before writing.

**⚠️ Dead code:** lines `:385-446` are an unreachable second copy of the upload
body, sitting after `return _describe(file_doc)` at `:383`.

### 3.6 Patch + print format

`patches/v1_0/create_salary_slip_print_format.py` (162 lines), registered in
`patches.txt` under `[post_model_sync]`. Idempotent.

- Creates 6 Custom Fields on Salary Slip (`:24-73`): `pan_number`, `uan`,
  `pf_number`, `esic_no`, `client_code`, `date_of_joining` — Indian payroll
  statutory fields.
- Creates 1 Custom Field on **Salary Component**: `custom_show_in_print` (`:76-84`).
- Upserts Print Format `"Salary Slip"` (`:119-157`) with a **conflict guard**
  (`:136-144`): throws if a Print Format of that name exists for a *different*
  DocType. Temporarily sets `frappe.flags.in_migrate` (`:150-157`) because
  `Print Format.validate()` refuses to update standard formats otherwise.
- `name` is excluded from the update dict (`:120-121`) — passing it would attempt
  a rename.

The template `templates/print_formats/salary_slip.html` (255 lines) enforces
three hard rules in its header (`:1-11`): accumulate totals with `namespace()` (a
bare `{% set %}` inside `{% for %}` always reads 0); never call
`frappe.get_doc()` per row; render **only** components flagged
`custom_show_in_print`, and compute every total from that filtered set alone.

### 3.7 Store: indents and project items (added 2026-10-13)

Read-only projections supporting the purpose-first Store redesign. **Neither
writes a doctype** — they use stock ERPNext doctypes unchanged and only answer
two questions the client cannot answer safely: "what does this project need?" and
"what is still owed?".

#### The doctype chain (all fields already existed; none were used)

```
Project ──(BOM.project)──> BOM ──explode──> Material Request Item ──> Material Request
                                                              │.project, .bom_no
Stock Entry ──.project──> Project
Stock Entry Detail ──.material_request / .material_request_item──> Material Request
```

`BOM.project` is the **only** bridge from a Project to an item list. ERPNext's
`Project` doctype has no item child table, `Project Template` has only tasks, and
there is **no whitelisted endpoint anywhere in v15 that returns a project's
items**. So a project with no tagged BOM genuinely has no items.

#### `get_project_items(project, company, bom, qty)`

Why it exists rather than calling ERPNext directly — three reasons, all
load-bearing:

1. `bom.get_bom_items` has **no `has_permission` call** (`bom.py:1257`). Calling
   it from the SPA would let any authenticated user read a project's bill of
   materials. The wrapper checks BOM read explicitly.
2. `get_bom_items` hardcodes `include_non_stock_items=True` (`bom.py:1259`), so it
   returns consumables a Stock Entry rejects with *"is not a stock Item"*.
3. It cannot be used with `fetch_exploded=1` for form prefill: the exploded read
   comes from `BOM Explosion Item`, which has **no `uom` or `conversion_factor`
   column**, and `Material Request Item` requires both. The wrapper uses
   `fetch_exploded=0` and back-fills from `Item.stock_uom`.

Outstanding = `stock_qty - ordered_qty` per item — the same expression
`make_stock_entry`'s `update_item` uses (`material_request.py:757-761`).
**`received_qty` is never used**: it is Purchase-flow only and stays `0` for
Stock-Entry-backed requests.

A project with several BOMs returns them all and the UI asks; guessing would put
the wrong item codes on an indent. Passing a `bom` that is not tagged to the
project throws rather than silently returning another project's items.

Fails closed: a BOM read raises rather than returning `[]`, because an empty list
reads as *"this project needs nothing"* and would push the user to free-text an
item list that should have been generated.

#### `get_indent_queue(company)`

Submitted, unfulfilled Material Requests for the storekeeper. Restricted to
**Material Issue / Material Transfer / Customer Provided** because that is
ERPNext's own gate in `make_stock_entry` (`material_request.py:816-822`);
Purchase and Manufacture are routed through PO/PR and Production Plan, so
offering them here would surface a "Give Items" button that can only fail.

Items already fully issued are dropped, so a finished request does not sit in the
queue. For Material Transfer the source warehouse is read from `from_warehouse`
(the other two use `warehouse`), mirroring `update_item`.

#### `get_indent_list(purpose, scope, company, status, search, start, limit)`

Powers the Project / General split. **It exists because Frappe cannot express
that split as a list filter.**

`get_filter` (`frappe/utils/data.py:1940`) sanitises a filter's fieldname and
resolves it against the **parent** meta. `items.project` is not a field of
`Material Request`, so it falls through to the child-table branch, which sets
`f.doctype = "Material Request Item"` — and `prepare_filter_condition` then just
*appends* `` `tabMaterial Request Item` `` with **no join**. The result is a
cross join: an indent with three items on one project comes back three times and
paginates wrongly. Verified against MariaDB — N parents × M items, no dedupe.

So the split is computed here instead:

1. `frappe.get_all("Material Request", ...)` → candidate names. **`get_all`
   still applies read permissions** (it only skips them with an explicit
   `ignore_permissions=True`), so the selection stays permission-checked.
2. One query for every item's `project`, not one per request.
3. Split in Python, paginate in Python, then fetch the page's rows and restore
   the computed order.

`scope="all"` interleaves the two buckets rather than listing all project indents
then all general ones, so the default view stays ordered by recency across both.
Candidates are capped at 2000.

The server owns the purpose→type map in `SPA_REQUEST_PURPOSES`: the client sends
a purpose key, never a `material_request_type`, so a caller cannot create a
request of a type the map never vetted.

#### `get_item_uom_options(item_code)`

Everything the Purchase Receipt screen needs to render a row's UOM control in
one call: `{stock_uom, uoms: [{uom, conversion_factor, must_be_whole_number}]}`.

It exists instead of reading `Item.uoms` over REST, or of calling ERPNext's
`get_conversion_factor` once per candidate UOM, because `must_be_whole_number`
has to come back in the same payload — `validate_uom_is_integer`
(`purchase_receipt.py:276-278`) rejects a fractional qty against a UOM flagged
that way, so knowing it is the difference between catching it in the form and
catching it on save. The stock UOM is always present in the result even if no
conversion row exists, because it is by definition factor 1.

#### Purchase Receipt: which POs are receivable

Not a guess — ERPNext derives Purchase Order `status` from `per_received`
(`controllers/status_updater.py`), and only two of the nine statuses mean
"something is still to receive":

| Status | Condition | Receivable |
|---|---|---|
| `To Receive and Bill` | `per_received < 100 and per_billed < 100 and docstatus == 1` | ✅ |
| `To Receive` | `per_received < 100 and per_billed == 100 and docstatus == 1` | ✅ |
| `To Bill` | `per_received >= 100` | ❌ fully received |
| `Completed` / `Closed` / `On Hold` / `Cancelled` / `Draft` | — | ❌ |

`make_purchase_receipt` itself only maps lines where
`abs(received_qty) + abs(already_mapped) < abs(qty)` and
`delivered_by_supplier != 1`, and sets `qty = qty - received_qty`. So an
already-received PO yields an empty document rather than an error — the picker
filters on status and the form renders a "nothing outstanding" state.

#### Quantity arithmetic: do not duplicate it client-side

| Quantity | Source of truth |
|---|---|
| Outstanding on an indent | `stock_qty - ordered_qty` on Material Request Item |
| Progress % | `per_ordered` (saturates at 100 on over-issue — `status_updater.py:484-506`) |
| What a Stock Entry becomes | `material_request.make_stock_entry` (whitelisted, `material_request.py:754`) |
| What a Purchase Receipt becomes | `purchase_order.make_purchase_receipt` (whitelisted, `purchase_order.py:731`) |
| UOM factor for an item | `get_conversion_factor` / `get_item_details` (`get_item_details.py:1461`, `:59`) |
| Stock qty on a receipt | `qty × conversion_factor` |
| Stock availability | `Bin.actual_qty - Bin.reserved_qty` |

`material_request.make_stock_entry` already maps purpose, warehouses, the
`material_request`/`material_request_item` linkage and the outstanding qty.
**Do not hand-roll it.** The `Stock Entry` `on_submit` hook
(`hooks.py:339-341` → `update_completed_and_requested_qty`) then maintains
`ordered_qty` and status.

---

### 3.8 Cross-app Script Reports (added 2026-10-16)

`Plate Stock Register`, `Plate Offcut Register` and `Plate Receipt Weight
Variance` live in `addsol_nl_custom` and are rendered inside the SPA's **Store**
module under `/store/reports/*` (the old `/reports/*` links redirect). The four
Sales Costing reports (`PreDesign Cost Variance`, its Summary, `Operation Cost
and Schedule`, and its Summary) are shipped in `erpnext_ui` under the
`Addsol Sales Costing` module and remain available in ERPNext Desk. The global Planning reports have
their own routes. The Planning section on each Project Dashboard links directly to
PreDesign Cost and Operation Schedule Plan. The dashboard counts both through
its permission-aware statistics query using the same Project filter as their lists.
The schedule list and Work Order picker query by the route Project. The single
form shows context, related documents and schedule rows together. Resource
assignment dialogs edit the same draft, and Save persists the entire plan.
Save reviews both optional assignment counts before standard validation. Routing
uses each row's head override or its Operation master, keeping the first occurrence
and matching schedule details. Clearing the link keeps the schedule. Replacing
rows requires confirmation and drops assignments for removed heads. Both saved
forms use PrintPreview with native Frappe printview permission checks (read or print).
PreDesign Cost shows its header, Cost Head rows and five responsive totals on one page.
Its Sales route retains the Project query for project-specific lists, forms and sidebar
selection. Planning tiles show the dashboard's permission-filtered status breakdown.
`SPA_CUSTOM_REPORTS` (`api.py`) maps a key to `(report name, owning app)`, and
`get_custom_report_data(report_key, filters)` runs it. Only the NL reports remain
optional and are checked server-side before they are offered.

**The plate register and the offcut register are TWO POPULATIONS, not two views
of one.** The plate register holds whole plates and the remainder a cutting
leaves behind; the offcut register holds the pieces a cutting produced. They
were one report until 2026-10-22, behind an `include_offcuts` checkbox that
defaulted to ON — so offcut rows sat inside the plate figures, distinguishable
only by a flag nobody was looking at. The filter is gone; each report owns one
population, so no figure is ever counted in two places. Adding a filter back to
merge them would undo the split.

**Auto-detection is entirely server-side, and it splits VISIBILITY from the
BOUNDARY.** Those two are different gates and conflating them shipped a bug.

*Visibility* — should the tile, sidebar entry and route guard exist?
(`_custom_report_available`) — four fail-closed checks:

1. `frappe.get_installed_apps()` — `addsol_nl_custom` is NL-only and
   `required_apps` is deliberately `[]`, so nothing else would notice a site
   without it.
2. `frappe.db.exists("Report", name)` — the app can be installed without the
   fixture imported.
3. `Report.is_permitted()` — reads the **`roles` child table** (not the legacy
   `role` field) and intersects it with `frappe.get_roles()` via `has_common`.
   An empty roles table means *everyone* may see it.
4. not `doc.disabled`.

*The boundary* — may this user actually RUN it? `get_custom_report_data`
authorises through `frappe.desk.query_report.get_report_doc(report_name)`,
which adds a **fifth** check the visibility path deliberately does not:
`frappe.has_permission(doc.ref_doctype, "report")`.

⚠️ **Do not put that fifth check in the visibility gate.** It is a trap. The
ERPNext desk's report LIST is a plain `frappe.client.get_list` over the Report
doctype (`frappe/desk/reportview.py:45`) and consults **neither**
`is_permitted()` nor the `ref_doctype` report permission — only
`get_report_doc`, at run time, enforces the fifth check. Gating the tile on it
made the SPA **stricter than the desk**: `Plate Stock Register` declares
`ref_doctype: "Serial No"`, and stock ERPNext grants that doctype read
permission but usually not the `report` permtype, so the report was listed in
the desk and silently absent from the SPA. Users with every role still could
not see it, because "all roles" says nothing about a *doctype permtype*.

Cost of leaving it out: none. A user who may see the tile but not run the
report gets a clear PermissionError on click, instead of a tile that does not
exist. Per AGENTS.md invariant 8, client gating is visibility/UX and the server
is the boundary. `_custom_report_availability` still MEASURES the fifth gate and
reports it as `run_blocked_by`, so the failure is diagnosable rather than
mysterious.

#### Two traps that fail silently

**`query_report.run()` silently misfiles the total row.** `generate_report_result`
(`query_report.py:112-156`) unpacks the report's return value as **six** slots —
`(columns, result, message, chart, report_summary, skip_total_row)`. Script
Reports still return the **five**-tuple
`(columns, data, message, total_row, chart)`. The 4th element is the report's own
TOTAL ROW, and under `run()` it lands in **`chart`**. Calling `run()` and reading
`result["chart"]` for totals renders the totals dict as a chart and the total row
**never appears**, with no error. `get_custom_report_data` therefore calls
`get_report_result()` and unpacks the 5-tuple itself via
`ljust_list(raw, 5)`. It also re-applies `get_filtered_data()` — `run()` does
that row-level security pass and `get_report_result()` does not, so skipping it
would show rows the desk hides.

**The column set is not knowable in the SPA.** A report may append a column at
runtime — `Plate Stock Register` used to append a `hidden` "Offcuts" column
whenever `include_offcuts` was falsy, before the offcuts moved to their own
report — so a hardcoded field list drops or shifts a column depending on a
filter the user toggled. The page renders whatever `columns` the report returns
(`pages/Reports/custom-report/format.js:visibleColumns`). The same applies to the
filter bar: `Report.filters` is a **`Report Filter` child table**, not JSON, so
fieldname/fieldtype/options/default are read off the Report record per call.
The Sales Costing Script Reports declare filters in their own JavaScript instead;
their exact filter allowlist is mirrored server-side in
`SPA_CUSTOM_REPORT_FILTERS`, and unknown submitted filter keys are still dropped.
`Report Filter.default` is Small Text, so a Check's default arrives as the string
`"0"` — which is **truthy in Python**, and the report tests
`filters.get("above_tolerance_only")` for truthiness. `_sanitise_report_filters`
collapses it to `1`/`0`, or the filter inverts silently.

**The grouping contract is a module, not a const inside the page.**
`pages/Reports/custom-report/reportPages.js` holds each report's
`groupBy`/`sum`/`ratio`/`constant`/`mixed`. It is a module of its own because
the contract is where a wrong number reaches a storekeeper, and the rules suite
asserts it against REAL rows: the offcut register's `value_per_kg` is a RATIO
over `total_value / total_weight`, never a sum, because summing the children's
per-batch rates produces a number that looks like a rate and is not one.

The client sends **only the key**. A report name reaching JavaScript would let
anyone who can edit the bundle aim the endpoint at a different report; the
rules suite asserts it does not (`comments are stripped first — a name in a
comment is not a leak, and this repo documents rationale in comments by
convention`).

---

### 3.9 Pending inspection report (added 2026-10-27)

The Store module has an **Inspection Pending** report at
`/store/inspection-pending` (tile in Store > Reports, sidebar child beside
Stock Balance). It is **not** a Quality Inspection list and **not** a cross-app
Script Report: the question is "what stock was sitting in the pending-QC
warehouse as of the selected date?" For today, match ERPNext Stock Balance's
`Bin` snapshot; for an earlier date, sum Stock Ledger Entries through that date.

- `UI Quality Inspection Settings.pending_inspection_warehouse` stores the site
  default. It is a `Link` to `Warehouse`, validated as non-group; an empty value
  is allowed so a site can pick a warehouse on the report instead.
- `get_pending_inspection_items` accepts an explicit `warehouse` so a second
  pending-QC location can be inspected without changing the site default. It
  reads the default when the argument is blank, returns `""` when nothing is
  configured. For today's as-of date it reads `Bin.actual_qty`, `stock_value`
  and `valuation_rate`, matching ERPNext Stock Balance. For a historical date
  it sums non-cancelled Stock Ledger Entries through the cutoff.
- Rows are expanded where tracking exists: one row per serial held at that
  cutoff, otherwise one row per batch. Serial and batch balances are rebuilt
  from signed bundle entries through the date, not current `Serial No`
  locations. Batch quantity is the **signed** sum
  of `Serial and Batch Entry.qty` joined through `Serial and Batch Bundle` to
  the warehouse's SLEs. Outward bundle entries are negative
  (`serial_and_batch_bundle.py:1207-1214`), so a transfer out reduces the batch
  instead of leaving the original receipt's quantity on the report.
- A tracked item whose serial/batch records do not cover the whole ledger
  balance keeps a remainder row at item level rather than hiding stock. If
  tracking detail overstates the ledger balance, the report uses one item-level
  row for the full ledger quantity rather than overstating stock.
- Permission is enforced server-side: read on `Bin`, `Item`, `Serial No`,
  `Batch` and `Stock Ledger Entry`, plus
  `frappe.has_permission("Warehouse", "read", doc=selected)`. A probe error
  fails closed. The route therefore has **no `RequireReportAccess`** guard and
  the tile has no `reportKey`; `canReadReport` cannot describe this report.
- The response includes `currency` from the warehouse's company so the page can
  format value without hardcoding a currency. Pagination is server-side
  (`start`, `limit`, capped at 200); rows are ordered by item, batch and serial.
- `batch_no` and `serial_no` filter the EXPANDED rows, before paging and before
  the stock-value total. They are not Bin columns -- a Bin can hold several
  batches -- so applying them in the Bin query would make the filtered total
  describe the whole Bin while the table showed one batch.
- Each row also carries the most recent **positive SLE** `voucher_type` /
  `voucher_no` for its serial, batch, or item. Quality Inspection requires
  `reference_type` and `reference_name`, so the report forwards them to
  `/quality/inspection/new`; the frontend drops a voucher type that is not in
  the QI doctype's seven `reference_type` options.
- `lib/inspectionPrefill.js` parses those query parameters into initial form
  state, rejects an unknown inspection/reference type, and will not prefill an
  orphaned `reference_name`. Prefill deliberately suppresses restoring an older
  in-memory inspection draft; the draft itself is left untouched.
- `after_migrate` seeds `Factory Inward (Pending QC) - NLEPL` when that
  non-group warehouse exists. Otherwise it uses a prefix match **only** when
  exactly one non-group warehouse matches `Factory Inward (Pending QC) - %`. It
  never overwrites an existing selection and leaves an ambiguous site alone.
  The default lives on the settings page, so another company can point it at
  its own warehouse.

The report page keeps its selected warehouse in component state after the first
response. Otherwise clicking Refresh could fall back to a newly changed site
default while the user believes they are still looking at the warehouse they
selected.

---

## 4. Frontend architecture

### 4.1 Provider order (`main.jsx`)

`I18nProvider → ToastProvider → HeaderProvider → RoleProvider → App`

Theme is initialised before mount from `localStorage["app_theme"]`
(`main.jsx:13-28`), defaulting on parse failure.

### 4.2 Routing

`HashRouter` (`App.jsx:66`). ~50 routes. Per-hub generic trio
(`/:hub/:doctype`, `/new`, `/:name`) for `/hr`, `/sales`, `/purchase`, `/ess`,
`/store`, `/quality`.

Lazy chunks (`App.jsx:36-44`): Quality reports, and all three Reports pages —
kept out of the initial bundle mainly to defer **recharts**.

Print: `/ess/print/:doctype/:name` and generic `/:hub/print/:doctype/:name`.

**HashRouter is why the route guards exist** — every URL is a plain hash anyone
can type or bookmark, so hiding a nav item is not access control.

### 4.3 `services/api.jsx` — the only HTTP layer

- Base `/api`, overridable by `VITE_API_BASE_URL` (`:1-5`)
- CSRF fetched once from `erpnext_ui.api.get_csrf_token`, cached in memory, sent
  as `X-Frappe-CSRF-Token` on every unsafe method (`:19-38`)
- **One** automatic retry on `exc === "CSRFTokenError"` — session rotation must
  not silently lose a write (`:163-166`)
- **Failure is decided by HTTP status + `json.exc`, never by `_server_messages`**
  (`:180`). Frappe attaches `_server_messages` to successful responses as
  msgprint's out-of-band channel (commonly `"[]"`); treating its presence as an
  error made every successful Leave Application save throw.
- `parseServerMessages` (`:83-128`) maps **top-level** fields only; child-table
  refs like `expenses[0].amount` stay in the flat list (`:122-125`)
- `uploadFile` (`:236-279`) is a separate multipart path that sends CSRF **twice**
  (header + `csrf_token` form field) because same-origin and cross-origin setups
  read different sources
- `ApiError` carries `{exc, status, fieldMessages, messages}`

### 4.4 `lib/` — the domain rules. Read these before touching anything.

| Module | What it encodes |
|---|---|
| `docTransition.js` | The document state machine. §8.1 |
| `approvalMeta.js` | Meta-safe doctype introspection; `PREFERRED_STATUS_FIELD` Expense Claim→`approval_status`; `IMPLICIT_FIELDS` (name/owner/creation/modified/modified_by) never filtered out — `name` has no DocField row; meta cache stores the promise, **failures are not cached**; `getWorkflowStateField` + `withWorkflowField` add the Workflow's state column, which `resource/DocType/` cannot report. §8.3 |
| `employeeScope.js` | Filing-on-behalf. Identity = `Employee.user_id == session.user`, **without** `ignore_permissions` so a user always sees their own record. `canSelect` probe: read 2 active Employees, if any ≠ mine I may file for others. `isEmployeeLocked` pins self-only users |
| `leaveApproval.js` | No-Workflow leave approval. `canActAsLeaveApprover` is an **exact User-id match** on `leave_approver` (`:26-28`) — narrow on purpose, else an employee approves their own leave. Uses `frappe.client.set_value` (not PUT) so only `status` is touched (`:61-81`) |
| `namedApprovers.js` | `hrms...department_approver.get_approvers`. Must send `doctype` **both top-level and inside filters** — omitting the nested copy raises `UnboundLocalError: parentfield` (`:29-32`). Returns **tuples** `[name, first, last]`. The HRMS helper **throws** rather than returning `[]` — treat a throw as "no approvers" |
| `profileFlags.js` | ESS HR gate. Uses **presence** of `workflow_state` as a per-site capability signal: absent or `null` → no warning; any non-`"Approved"` → warn. Deliberately ignores `custom_hr_approved` because permlevel>0 fields are stripped from REST for non-privileged users |
| `formValidation.js` | `validateRequired` skips layout-break fieldtypes and `hidden`; `focusFirstError` uses `[data-field="X"]` (the contract `FormField` sets) and defers one frame via `requestAnimationFrame` so errors paint before focus |
| `filterChips.js` | `listFilterHandlers` — **every** filter mutation resets to page 1 |
| `statusTones.js` → `components/List/` | `statusTone()` uses **ordered keyword regexes** because Workflow states are admin-authored and un-enumerable client-side. Order is load-bearing: `pending` is tested **before** `approv`, else "Pending Approval" renders green; `cancel` maps to `open`, before pending |
| `mapVariant.js` | Legacy bootstrap variant → shadcn Button (still consumed by `PageToolbar`, `ActionBar`) |
| `tileNav.js` | Tile click → navigate; create click → `/app/<slug>/new-<slug>` new tab if `nativeForm` |
| `gridCorners.js` | Deliberate no-op returning `""`. Cards stay square |
| **`storePurposes.js`** | The purpose→doctype contract for the Store module. §4.8 |

### 4.5 `config/`

- `moduleAccess.js` — role→module coarse pass + `gatedBy` refinement. §5
- `doctypes.js` (338 lines) — per-doctype `titleField`/`subtitleField`/
  `metaField`/`statusField`, `searchFields`, `baseFilters`, `form.layout`,
  `printFormat`, and two behaviour flags:
  - **`nativeForm: true`** (11 doctypes: Salary Structure, Opportunity,
    Quotation, Sales Order, Sales Invoice, Purchase Order/Receipt/Invoice,
    Supplier Quotation, Request for Quotation, Stock Reconciliation) → row click
    opens ERPNext desk in a new tab
  - **`readOnly: true`** — Overtime Log (`:98`), Salary Slip (`:108`) → render
    print preview, no editable form
  - Forced layouts: `Employee` → `stepper` (`:30`), `Leave Type` → `single` (`:59`)
  - ⚠️ `Employee` sets `printFormat: "Employee Appointment Letter"` (`:28`) but
    **no patch in this app creates that Print Format**. See §9.3.
- `topBar.js` — composition flags only. `pageToolbar: true` puts page actions in a
  fixed bottom bar.

### 4.6 Context

- **`RoleContext.jsx` — the security spine.** Fetches `get_current_user` +
  `get_ui_access` in parallel. `doctypeAccess` **defaults to
  `{approvals:{},reports:{}}`** (`:18-26`) and its error path calls
  `getFailClosedModules()` (`:58-65`), because the previous fallback
  `getAccessibleModules(["*"])` returns exactly ESS + Approvals + Reports —
  a network blip used to hand every user the Approvals hub.
- `ToastContext.jsx` — sonner wrapper; `MutationObserver` on
  `documentElement[data-theme|lang|dir]` so toasts flip theme and move to
  `bottom-left` under RTL.
- `HeaderContext.jsx` — `header` config + `shellMode` (`"default"|"list"`);
  `ListLayout` sets `"list"` so `AppShell` suppresses the bottom action bar.

### 4.7 i18n, theme

3 languages `["en","hi","ar"]`, default `en`, `localStorage["app_lang"]`.
`RTL_LANGUAGES = ["ar"]` → `<html dir>` synced on `languageChanged`.
Namespaces are **one JSON pair per module** (7 per language, 21 total) so
parallel work never collides on `translation.json`: `translation.json` (core),
`approvals`, `ess`, `store`, `ops` (production/quality/reports/print),
`commercial` (hr/sales/purchase/demo), `reports`.

`ThemePanel` writes ~20 CSS custom properties + `data-theme` via
`utils/theme.js applyTheme()`, persisted to `localStorage["app_theme"]`.

### 4.8 `config/storePurposes.js` — the Store vocabulary (added 2026-10-13)

The single place mapping **what a person wants to do** onto **what ERPNext
stores**. A user picks a *purpose*, never a doctype. Pure data — no React, no
i18n, no api import — so it can be asserted in `.smoke-tmp/rules.jsx` without a
DOM.

Three defects it exists to prevent, all of which shipped:

1. **Invalid doctype values.** The old Store hub offered
   `material_request_type: "Transfer"` and `"Material Receipt"`. ERPNext v15's
   Select options are `Purchase | Material Transfer | Material Issue |
   Manufacture | Customer Provided` — Frappe's `_validate_selects`
   (`base_document.py:892`) threw **HTTP 417** on every save.
2. **One concept, two names.** The raw enum and the display label lived in two
   parallel namespaces (`store.types.*`, `store.entryTypes.*`) that drifted, so
   one screen said "Material Transfer" and another said "Transfer".
3. **Shared vocabulary across documents.** "Material Issue/Transfer/Receipt"
   names both a *Material Request type* and a *Stock Entry purpose* — opposite
   directions on different documents. That collision is the actual reason people
   could not tell which to pick.

**Request purposes** → Material Request: `indent` → Material Issue, `purchase` →
Purchase, `transfer` → **Material Transfer**, `production` → Manufacture,
`customerProvided` → Customer Provided. Only the first three are
`fulfillableByStore`, mirroring ERPNext's own gate.

**Stock Entry purposes** → the nine standard entries, each carrying which
warehouse sides to show and whether a Work Order is required, derived from
`validate_warehouse` (`stock_entry.py:826-900`):

| Group | Purposes |
|---|---|
| `everyday` | issue, receipt, transfer |
| `manufacturing` | transferForManufacture, consumption, manufacture |
| `correction` | repack, disassemble, subcontractor |

Two facts encoded there:

- **`stock_entry_type` is a Link to the `Stock Entry Type` doctype**, not a
  Select. The nine standard records simply happen to share their purpose's name.
- **`purpose` is hidden, read-only and `fetch_from`-derived.** Posting it is
  pointless — `set_fetch_from_value` (`base_document.py:869-890`)
  unconditionally overwrites it. `buildStockEntryPayload` therefore **never
  emits `purpose`**, and 26 smoke assertions guard that.

`store.json` gained the matching `store.purposes.*`, `store.giveItems.*`,
`store.projectItems.*`, `store.movements.*` and `store.labels.*` namespaces in
**all three locales** (323 keys each, verified identical).

### 4.9 Layout

`AppShell.jsx` (531 lines) — `NAV_SECTIONS` (`:67-294`) is the nav model,
4 sections with layered gating:

| Section | Gating |
|---|---|
| main | Home; Approvals (`moduleKey` + doctype gate) |
| operations | Store (`Stock`), Quality (`Quality`), **Production — no `moduleKey`, always visible** |
| people | Requests (`ESS`), ESS (`ESS`), HR, Sales, Purchase |
| insights | Reports (`Reports` + per-child `reportKey`) |

Items filtered by `!item.moduleKey \|\| hasModuleAccess(...)` (`:414-416`);
report children by `canReadReport(child.reportKey)` (`:312-314`). A parent whose
every child is withheld renders as a plain link so the section doesn't open onto
nothing (`:329-340`).

---

## 5. Access control — the complete model

**Layer 1 — role names → coarse module list.** `getAccessibleModules(userRoles)`
(`moduleAccess.js:103-112`). `"*"` matches everyone.

| Module | Roles | Extra |
|---|---|---|
| HR | HR Manager, HR User, Administrator | |
| Sales | Sales Manager, Sales User, Administrator | |
| Purchase | Purchase Manager, Purchase User, Administrator | |
| Stock | Stock Manager, Stock User, **Manufacturing User**, Administrator | |
| Quality | Quality Manager, Quality User, Administrator | |
| ESS | `"*"` | **`public: true`** |
| Approvals | `"*"` | `gatedBy: "approvals"` |
| Reports | `"*"` | `gatedBy: "reports"` |

**Layer 2 — real doctype read permission.** `applyDoctypeAccess(modules, access)`
(`moduleAccess.js:144-158`): a `gatedBy` module survives only if the user can
read **≥1** backing doctype, because a hub with nothing in it is a blank page
that still confirms which doctypes exist.

**Fail-closed.** `getFailClosedModules()` (`moduleAccess.js:126-130`) returns only
`public: true` modules — i.e. ESS alone. Used on both the no-session and the
request-failure path.

**Route guards** (needed because of HashRouter):
- `RequireApprovalDoctypeAccess.jsx` — also blocks *unlisted* doctypes:
  `#/approvals/Employee` resolves to `undefined` = no access, so this route can't
  become a permission-free door to any list the SPA can render
- `RequireReportAccess.jsx` — one per report route, `reportKey` must match
  `SPA_REPORT_DOCTYPES` in `api.py:25-29`

Both return `null` (no flash) while permissions load.

**Deliberately NOT client-gated** (server is the only boundary):

| Thing | Why |
|---|---|
| Leave Application row delete | `LeaveApplicationList.jsx:186-189` — surface the server's `PermissionError` verbatim |
| All `GET resource/*` queries | Frappe permission-filters the response; a denial is an empty list |
| HR / Sales / Purchase hub pages | `App.jsx:238-241` serves `GenericList` with no module check. An unauthorized user sees the tile and an empty/erroring list, not a refusal |
| ~~Stock Entry valuation~~ — **fixed** | `enrichValuation` is wrapped in `try`/`catch` and falls back to a zero-valued map, so a site without `shopfloor` now shows an unvalued entry instead of a thrown render |

---

## 6. The generic CRUD engine

### 6.1 `GenericList`

`components/GenericList/index.jsx` (471 lines). Requests `BASE_FIELDS`
(`name, owner, creation, modified, docstatus`) + 4 config-derived display fields
(`:24`). Query: `GET resource/<dt>` with `fields`, `filters`, `order_by:
"modified desc"`, `limit_start`, `limit_page_length`; search becomes `or_filters`
of `[searchField,"like","%q%"]`; count in parallel via
`frappe.client.get_count` (`:253-260`).

`config.baseFilters` (`:216-231`) are merged in **first** and are not clearable
from the filter bar — a user ticking a status chip must not be able to widen a
list past a business rule. This field was documented in `doctypes.js` and set on
two entries but **never read anywhere**, so it silently did nothing until
2026-10-13. A chip on a field that already has a base filter is ignored rather
than overriding it. First real user: `BOM`, filtered to `is_active = 1`.

Filter config is **auto-discovered** from `resource/DocType/<dt>` (`:112-196`):
a hardcoded `PRIORITY_FIELDS` list scanned first (`workflow_state, status,
company, department, supplier, customer, employee, employee_name, posting_date,
transaction_date, from_date, to_date, item_code, item_group`), then any
remaining Link/Select/Date, **capped at 8**.

Row click → `nativeForm` desk tab / `readOnly` print preview / SPA form
(`:354-369`). Page size 10.

> ⚠️ Unlike the Approvals screen, GenericList does **not** meta-validate its field
> list. A config field the doctype lacks fails the whole query.

### 6.2 `GenericForm`

`components/GenericForm/index.jsx` (1071 lines).

**Meta discovery** (`:497-572`): `GET resource/DocType/<dt>` plus, in parallel,
`GET resource/DocType/<child>` for every `Table` field. `initialDoc` skips
`SYSTEM_FIELDS` and layout-break fieldtypes; `Check` → `0`, `Table` → `[]`, else
`null`.

**`buildLayout.js`** (241 lines): hierarchy is **Tab Break → tab → Section Break →
section → fields**. Fields before the first break go into an implicit section
under an implicit tab so nothing is dropped (`:56-115`). `resolveLayoutMode`
(`:120-147`): config override wins; else `≤12 fields && ≤2 sections && no tabs` →
`single`; `>30 fields || ≥5 sections || >5 tabs` → `tabs` if tabbed and `≤40`
fields, else `stepper`; `hasTabBreak` → `tabs`; `≥3 sections && >12 fields` →
`tabs`. `buildSteps` (`:155-225`): one step per tab if tabbed, else per section
merging tiny sections up to 12 fields; **Table-only sections always flush to
their own step**.

**Field type map** (`fieldTypes/index.js:25-58`):

| ERPNext fieldtype | Component |
|---|---|
| Data | DataField |
| Small/Text/Long Text | TextField |
| Select | SelectField (splits `options` on `\n`) |
| Link | LinkFieldWrapper → LinkField with `field.options` |
| Date / Datetime / Time | DateField / DatetimeField / TimeField |
| Currency / Float / Int / Percent / Rating | CurrencyField (**hardcoded ₹**) / FloatField / IntField / FloatField / IntField |
| Check | CheckboxField (writes 1/0) |
| Read Only | ReadonlyField |
| fallback | DataField |

`isReadOnly = docstatus >= 1 || config.readOnly` (`:164-165`).
`SYSTEM_FIELDS` stripped before save (`:57-62`). Delete only at `docstatus === 0`
(`:644`). Grid: 3+ fields/row → `md:col-span-4`, 2 → `col-span-6`, 1 → `col-span-12`;
`Check` renders bare; `Table` renders full-width.

**Field change** (`handleFieldChange` `:170-219`): mark dirty → set value → clear
that field's error → **`fetch_from` auto-population** for changed Links → debounced
(1500 ms) `POST method/frappe.client.validate`, only for doctypes containing a
`Table`, copying back `total_qty, total, net_total, total_taxes_and_charges,
grand_total, rounded_total, in_words` (`:224-248`).

### 6.3 Two contracts that look like mistakes and are not

**The `docRef` pattern.** Toolbar actions are registered in an effect that
deliberately does **not** depend on `doc`; handlers therefore closed over a stale
document and Save POSTed stale data, discarding edits. Every handler reads through
`docRef.current` (`:95-110`). 9 copies across the app. `Quality/entry/InspectionForm`
extends it with `overallStatusRef`/`parametersRef`.

**`dirty` is event-based, never diff-based.** Only `updateField`/
`updateFieldObject` set it. Effects also write to `doc` — employee scope defaults,
auto-selected approvers, server-calculated totals — and those are not edits.
Diffing would report a freshly-opened form as dirty and leave Submit permanently
hidden.

---

## 7. Module-by-module business logic

### 7.1 Dashboard (`pages/Dashboard/index.jsx`)

Module tiles + 4 KPI cards from `frappe.client.get_count`, each
permission-filtered by Frappe: Purchase Order `status=Pending` (`:68`),
Expense Claim `status=Open` (`:73`), Job Card `status=Open` (`:78`),
Quality Inspection `status=Pending` (`:83`). Sequential awaits. Approvals renders
as a highlighted card with a destructive badge only when the count > 0
(`:134-164`).

### 7.2 Requests — Leave / Attendance / Expense

The most business-dense area. All three share: `docTransition` +
`approvalMeta` + `employeeScope` + `namedApprovers`.

#### Leave Application

Fields: `employee, leave_approver, leave_type, from_date, to_date, half_day,
description` + read-only `docstatus/status/workflow_state`.

> HRMS stores the leave reason in **`description`** (label "Reason"). The form
> once sent a non-existent `reason` field which was silently dropped.

**Validation** (`LeaveApplicationForm.jsx:347-393`): employee, leave_type,
from_date, to_date, `leave_approver` (custom "select an approver") required;
`to_date >= from_date`; and a **leave-balance check** (`:377-385`) — only when
the employee has a real allocation row for that leave type, so a type like
*Leave Without Pay* with no allocation skips rather than failing against a fake 0.

`getTotalDays` (`:324-335`) = calendar days, minus 0.5 when `half_day`.
**No weekly-off/holiday exclusion** — deliberately left to the server.

Balance source (`:290-312`): `POST
hrms.hr.doctype.leave_application.leave_application.get_leave_details`.

Approver auto-selects **only when exactly one candidate exists** (`:254-285`);
otherwise left blank for an explicit choice.

**`status` Select is disabled when a Workflow exists** (`:980-985`) —
`apply_workflow` rewrites `status` from the next state's `update_value` on every
transition, so anything typed would be overwritten.

Lifecycle:
```
docstatus 0 (Draft)     → Save, Transitions, Approve/Reject*, Submit**, Back, Delete
docstatus 1 (Submitted) → Transitions (if workflow), Cancel*** (no workflow)
docstatus 2 (Cancelled) → Back, Delete   (isSubmitted = docstatus > 0, so locked)
  * only when no workflow AND currentUser === doc.leave_approver
  ** requires status ∈ {Approved, Rejected}
 *** hidden when a Workflow exists — the Workflow owns cancellation
```

GenericForm Save keeps an existing document on its current form. Saving a new
document replaces its `/new` route with the saved document route, so Submit is
available without returning to the list. The shared Close action returns to the
doctype list (or closes its parent surface for an embedded form).

#### Attendance Request

Fields: `employee, company, from_date, to_date, half_day, half_day_date,
include_holidays, shift, reason, explanation`.

- **No `status` field at all** — the lifecycle is `docstatus` + `workflow_state`;
  status renders as a read-only `DocStatusField`.
- `reason` is a **restricted Select of exactly `Work From Home` / `On Duty`**
  (`:900-910`) — matching HRMS's options.
- `company` is re-derived from the Employee on every employee change
  (`:183-191`); a one-time set-on-mount left it stale.
- Validation: employee, from_date, to_date, reason required; `to_date >= from_date`;
  `half_day && !half_day_date` → error on `half_day_date`.
- `half_day_date` quick-pills are **suppressed when the range exceeds 7 days**
  (`:805`).
- **Save-first submit** (`:497-510`): unlike Leave, `handleSubmit` on an unsaved doc
  saves it first.
- **No Approve/Reject** — HRMS has no approver column here.
- Unlike the other two request lists, **there is no blanket `docstatus != 2`** —
  cancelled rows are visible.

#### Expense Claim

Fields: `employee, company, expense_approver, posting_date, remark,
approval_status, expenses[]`.

- `approval_status` is **seeded to `"Draft"`** (`:63-75`) rather than defaulted at
  render — an untouched Save would `PUT approval_status: ""` and ERPNext rejects it.
  Same trick as Leave's `status: "Open"`.
- Validation: employee, company, `expense_approver` required; ≥1 expense row; each
  row needs `expense_date`, `expense_type`, `amount > 0`.
- `company` is a **permanently disabled read-only Input** (unlike Attendance Request).
- Total is client-computed and **never written** — the server recomputes.
- **No Delete, no Approve/Reject.** Expense approval is Workflow-only.
- `approval_status` Select disabled when a Workflow exists (`:722-728`).

### 7.3 Approvals hub

**5 doctypes** (`components/Approval/index.jsx:35-62`), matching
`SPA_APPROVAL_DOCTYPES`: Purchase Order, Expense Claim, Leave Application,
Quotation, Overtime Log (Overtime Log overrides `pendingStatus: "Draft"`).

**"My pending approvals" has no per-user filter.** `buildFilters`
(`ApprovalListPage/index.jsx:250-274`) scopes by (a) Frappe's permission system on
the query and (b) doctype-level base filters:

| Doctype | Base filter |
|---|---|
| *(all)* | `docstatus = 0` |
| Purchase Order | status not in `["Completed","Cancelled"]` |
| Expense Claim | status ≠ `"Approved"` |
| Leave Application | status in `["Open","Applied"]` |
| Overtime Log | status = `"Draft"` |

A selected status chip switches `docstatus` to `1` and pins the status field.
Additional chips are added only if `meta.fieldSet.has(field)`, else Frappe rejects
the whole query.

Leave Application's field list **includes `leave_approver`** — "Needed by the
preview to decide whether this user may Approve/Reject" (`:56-58`).

Who can approve (`ApprovalPreview/index.jsx:302-315`):
1. Workflow present → only transitions the logged-in role may run. If a Workflow
   exists but this user has **zero** transitions, the code must **not** fall back to
   raw document actions — the backend's decision stands.
2. No Workflow + Leave Application → `resolveLeaveApprovalActions`, shown only to
   the exact named approver.
3. No Workflow + other submittable doctypes → plain actions, Frappe enforces.

Default actions are filtered through `canSubmitDocument` (`:310-314`) — "offering
a button that can only fail is worse than omitting it". Footer precedence:
**Approve → Reject → (transitions else defaults)** — they never mix. Reject gets
a `ConfirmDialog`.

6 typed previews + `DefaultPreview`: PurchaseOrder, Quotation, Expense, Leave,
AttendanceRequest, OvertimeLog.

`ApprovalPreview` — **not** `PreviewRenderer` — fetches the full document
(`GET resource/<dt>/<name>`) once, because the list row is a projected field set
lacking items, taxes, payment schedule, terms and addresses. Both the preview and
the "Details" view consume that one document; fetching inside `PreviewRenderer`
left Details rendering the raw list row (a dozen fields, no items). `PreviewRenderer`
is now presentational and `DetailsPanel` shows a curated, meta-labelled field set
per doctype instead of dumping `Object.entries(doc)`.

Quotation and Purchase Order compose the same shared sections
(`PreviewRenderer/types/shared/`) in this order — summary band, financial summary
+ **Payment Terms**, Terms & Conditions, compact item table, addresses. Order is
the point: management approves the commercial terms, and the old card-per-item
layout pushed them below two screens of item text. Items are a ~38px table row
with the rich-text description collapsed to one plain-text line (editor markup
cannot be clamped, so it must be stripped) and expanded on demand. There is ONE
scroll container — the modal body; long legal terms keep a bounded inner scroll.

`lib/money.js` formats every amount (`formatMoney` / `formatQty`). It tests the
raw value for `null`/`undefined`/`""` **before** `Number()`, because
`Number(null) === 0` and `0` is finite — the obvious `isFinite(Number(x))` guard
renders `₹0.00` for an amount the server never sent, which reads as "free".

With a Workflow, Reject asks for confirmation (`approvals.rejectConfirmTitle`) and
every footer button shows a per-action `Spinner` via `busyKey`. Labels are shown
at **every** breakpoint: icon-only Approve/Reject made the approver decode a tick
against a cross.

**The workflow-transition probe is a POST, deliberately.** It sends the complete
document as JSON, which on a quotation with terms text and an item table is tens
of kilobytes; in a query string that exceeds the ~8 KB request line nginx/Apache
allow, the probe answers 414, the catch reports "no workflow" (invariant 4), and a
pending document is shown with no Approve/Reject buttons at all. A JSON body
populates `frappe.form_dict` exactly as query parameters do
(`services/api.jsx:268-270`, `api.py:827-847`).

> `components/Approval/ActionButtons/index.jsx` is **dead** — two hardcoded
> Reject/Approve buttons with no handlers.

### 7.4 Reports

All three routes are guarded by `RequireReportAccess reportKey=…`, and keys must
match `SPA_REPORT_DOCTYPES` (`api.py:25-29`).

**Attendance** — `AttendancePage.jsx` (671 lines) + Calendar/Grid/Legend.
`normalizeStatus` folds `HD/A` and `HD/P` → `HD` (`:62-65`). The WFH bucket counts
as its own slice **and** toward Present; the pie subtracts WFH from Present so
slices are distinct (`:180-187`). Attendance rate is computed **only when
`can_view_others`**; working days exclude `WO`, `H` and empty; `HD` = 0.5.
`AttendanceGrid` passes the **full English label** to `clickStatus` because the
page string-compares against it (`:20-23`).

**Leave Balance** — shared by ESS and Reports via a `context` prop. The
department+employee filter panel and CSV export render **only when
`can_view_others`** (`:334-405`). Matrix cell tone (`:701-717`): `allocated <= 0`
→ muted; `balance <= 0` → destructive; `balance < allocated * 0.25` → warning.
Fiscal year always comes from the server response, never the browser. CSV export
is entirely client-side via `Blob`.

**Overtime** — `GET resource/Overtime Log` for a date range, limit 500,
**org-wide with no employee filter**; gated purely by read permission on
`Overtime Log`.

### 7.5 ESS

- **Profile** — read-only, print via `frappe.utils.print_format.download_pdf`,
  documents modal. `loadProfile({silent})` avoids a loading swap because that
  would unmount the open modal (`:122-162`).
- **EmployeeDocuments** — types come from the server; after upload the server
  flips the Employee to *Pending HR Approval* so the parent does a **silent**
  reload so the banner updates without closing the modal. Delete is guarded by a
  nested `ConfirmDialog`.
- **Attendance** — personal calendar. Cell precedence: **a real Attendance record
  always beats weekly-off/holiday** (`:280-281`). `isMissing = !att && isPast &&
  !isWeeklyOff && !isHoliday`. Click routing → check-in logs (Present) or a
  day-detail modal offering **deep links** to `/requests/leave/new?from_date=…` and
  `/requests/attendance/new?from_date=…&to_date=…` (`:288-294`).
- **OvertimeLogs** — read-only; `Overtime Log` is `readOnly: true` in
  `config/doctypes.js`.

### 7.6 Store

Rewritten 2026-10-13 from doctype-shaped tiles to **purpose cards**. See §3.7
for the endpoints and §4.8 for the vocabulary.

**Hub** (`pages/Store/index.jsx`) — three labelled sections:

| Group | Tiles | Card click goes to |
|---|---|---|
| *I need something* | one per `REQUEST_PURPOSE_KEYS`: Raise an Indent, Ask Purchase to Buy, Move Stock Between Stores, Customer's Material, For Production | **the form** |
| *I keep the stock* | **Receive Material** (Purchase Receipt), Give Items (the queue), Stock Entry | their own screen |
| *Lookups* | Stock Balance, Item, Warehouse, **Bill of Materials**, Delivery | their own screen |

**The dashboard is where you act.** A purpose card opens its form directly —
there is no intermediate list to click through. Purpose cards therefore do *not*
go through `createTileNav`: that handler derives a doctype from the route's last
segment on a create click, and the route is now
`/store/material-request/purpose/indent/new`, not a doctype name.

Browsing is deliberately a **separate** action ("All requests", a header action),
because reading existing requests is a different intent from raising a new one
and folding it into the card click would put a read action behind what reads as
a create action.

Routes:

| Route | Page |
|---|---|
| `/store/material-request` | the **single** browse surface — every purpose |
| `/store/material-request/purpose/:purpose/new` | the only way to create one |
| `/store/material-request/:name` | open/edit an existing request |

There is **no per-purpose list route**, and there is no purpose-hub page. Both
were removed on 2026-10-13: with cards going to the form, a per-purpose list had
no entry point, and the hub's cards merely restated the dashboard.
`get_indent_list` still accepts a `purpose` argument for when a scoped view is
wanted.

- **List** — segmented **All / Project indents / General indents**, with counts.
  Both the segment and the pagination come from `get_indent_list`; see §3.7 for
  why this cannot be done as a client-side filter. No "New" action: the list
  spans every purpose, so it has no single type to create.
- **Form** — no Purpose dropdown (the route supplies it). **Every item row carries
  its own Project.** Setting a project on a row loads that project's BOM via
  `get_project_items` and swaps that row's Item field to a `FormSelect` limited
  to those items, labelled `required`/`outstanding`; clearing it goes back to
  free `LinkField` search. Choosing a BOM item pre-fills qty with the
  **outstanding** figure rather than the full BOM quantity, because asking again
  for material already requested is how duplicate indents happen.
  Validation: company required, `customer` required for *Customer Provided*, and
  for *Material Transfer* both warehouses required **and different**.
- **Supplier quotations** — the request form's per-line **Remark** is
  `Material Request Item.description`, and `make_supplier_quotation` copies it
  onto the draft `Supplier Quotation Item`. The supplier response form therefore
  treats `description` as read-only context. The supplier's own comment is a
  separate `Supplier Quotation Item.ui_supplier_remark` Custom Field (created by
  `patches/v1_0/add_supplier_quotation_supplier_remark_field.py`), enabled and
  optional in `DEFAULT_ITEM_FIELDS`. Reusing `description` for it would overwrite
  the buyer's instruction.

  The supplier's confirmation email has its own settings
  (`supplier_acknowledgement_subject`, `_message`, `_print_format`) and attaches
  a Supplier Quotation PDF instead of inlining every item and price. The old
  inline table is a failure fallback only; PDF generation or a stale print
  format must not leave the supplier with no record. The internal response
  notification and the supplier acknowledgement are sent independently, so a
  missing buyer recipient cannot suppress the supplier's copy. The PDF is
  rendered as Administrator and then the Guest session is restored: Frappe's
  `printview` checks print permission, so a direct Guest render would always
  fall back to the inline table.

  The stock ERPNext Supplier Quotation form also gets a visible **Email
  Supplier** button (`public/js/supplier_quotation_desk.js`, via `doctype_js`).
  It is the one-click manual send, not the composer: it uses
  `supplier_quotation_email_subject`/`_message` and the same configured
  `supplier_acknowledgement_print_format`, attaches the PDF, and sends
  immediately after confirmation. The response-acknowledgement wording must not
  be reused here — a manual send is not a receipt for a response. The endpoint
  (`send_supplier_quotation_email`) requires read + email permission, derives
  the recipient from `contact_email` → `contact_person` → the supplier's
  default/first contact, and fails closed if the PDF cannot be rendered. It
  refuses a dirty form because the endpoint reads the stored document, and it
  refuses a cancelled quotation.
- **Give Items** (`pages/Store/indents/`) — the queue from `get_indent_queue`.
  Each indent expands to per-item outstanding quantity, editable for a partial
  issue. Submitting calls ERPNext's own
  `material_request.make_stock_entry`, then lowers each line's `qty` to what was
  typed (never raising it — `update_completed_qty` throws on over-issue),
  deletes the read-only `transfer_qty`, POSTs, and submits.
- **Purchase Receipt** (`pages/Store/purchase-receipt/`) — PO-first, with a
  direct-entry escape. Landing page lists submitted POs filtered to the statuses
  ERPNext derives from `per_received < 100` — `To Receive and Bill` and
  `To Receive` only — and shows `% received` so outstanding is visible before
  clicking. Picking one carries the PO name in `?po=`; the **form** maps it on
  mount through `purchase_order.make_purchase_receipt`, so nothing is written
  until Save and a reload re-maps cleanly.

  Four ERPNext constraints shape the form, all in `purchase_receipt.py` /
  `transaction_base.py`:

  | Constraint | Source | How the UI handles it |
  |---|---|---|
  | PO-linked rows are compared on **project, uom, item_code** — a mismatch throws *"Incorrect value in row N: UOM must be equal to 'Kg'"*, and `uom`/`conversion_factor` are excluded **only** when `is_return` | `purchase_receipt.py:306-316`, `transaction_base.py:96` | those fields are **locked** on a mapped row, not merely validated — a picker there could only produce a save failure |
  | duplicate `purchase_order_item` across rows throws *"Duplicate row"* | `transaction_base.py:109` | blocked client-side |
  | a UOM flagged `must_be_whole_number` rejects a fractional qty | `purchase_receipt.py:276-278` | flag fetched with the UOM list; enforced on the row |
  | future `posting_date` throws | `purchase_receipt.py:268` | validated |

  **Auto-conversion** is the point of the screen: item picked →
  `get_item_details` fills `uom`/`stock_uom`/`conversion_factor`/`stock_qty`/`rate`;
  UOM changed → `get_conversion_factor` rewrites the factor and `stock_qty` is
  recomputed as `qty × factor`, shown under the qty field (`×250 · 500 Nos`) so a
  mismatch surfaces before save. The UOM picker is rendered **only when the item
  has more than one UOM** — as of 2026-10-13 no item on the sample site does
  (all 458 have exactly one conversion row, equal to their stock UOM, factor 1),
  so today the field collapses to a read-only single value.

  Direct entry: `Buying Settings.po_required` decides whether it is offered. It
  is read with the already-whitelisted, already-permission-checked
  `frappe.client.get_single_value` (`frappe/client.py:182`), and the "Receive
  without a Purchase Order" action is **hidden when it is `Yes`** — better not to
  offer a path that cannot save.

- **Delivery Note / Stock Balance / Stock Entry** — unchanged; see below.

- **Delivery Note** — `DeliveryNotePicker` offers only **Sales Order** and
  **Pick List**, filtered `docstatus = 1 AND status != "Closed"`. SO→DN maps
  `qty = i.qty - (i.delivered_qty || 0)` and **drops lines at ≤ 0 remaining**
  (`:64-83`). `addRow` pre-fills the row warehouse from `set_warehouse`.
- **Stock Balance** — blanket `actual_qty != 0`; stock value computed
  **client-side** as `actual_qty * valuation_rate`; page size 20; read-only.
- **Stock Entry** (`components/StockEntry/`) — available = `stockQty - reservedQty`
  from `Bin` (`:190`). `getStockMode()` (`:121-126`): `"none"` for
  Purchase Receipt/Invoice, else `"strict"` (clamps qty to available). Warehouse
  mapping per entry type (`:284-301`). Material Receipt forces
  `basic_rate`/`valuation_rate`; other types set `allow_zero_valuation_rate` when
  valuation fell back (`:303-313`). Over-issue blocks submit and opens
  `StockFixModal` offering **remove vs adjust** (`:327-335`). Entry types are
  **hardcoded** (`api/LoadEntryType.jsx:9-21`). Submits via
  `POST resource/Stock Entry/<name>` with `{run_method:"submit"}` (`:343-345`).

### 7.7 Production

- **Work Order** — monitor-only, **no create/edit form**. Row click opens a
  read-only preview showing `completed_qty / qty` per operation.
- **Job Card** — the one page with a real state machine, driving
  `erpnext.manufacturing.doctype.job_card.job_card.{start,complete,pause}_job`:

| status | actions |
|---|---|
| Open | Start |
| Work In Progress | Pause, Complete |
| anything else | none |

List filters on **both** `docstatus != 2` **and** `status not in ["Cancelled"]`
(`:81-84`) — a Job Card can be submitted yet cancelled.

### 7.8 Quality

- **Inspection Parameter / Template** — response types are stored as versioned
  JSON in `custom_response_config` on the existing parameter master, template
  child row, and inspection reading. `qualityResponse.js` defines presets for
  numeric ranges, Yes/No, OK/Not OK, Pass/Failed, configurable choices, free
  text with a manual decision, numeric/text formulas, and exact values. The
  migration patch `add_quality_response_configuration` adds these fields and
  per-reading remarks to existing ERPNext doctypes; run `bench migrate` after
  deploying. Template criteria map onto ERPNext's existing
  `numeric`/`formula_based_criteria`/`manual_inspection`, `min_value`, `max_value`,
  `value`, `acceptance_formula`, and `reading_value` fields.
- **InspectionForm** — ERPNext recalculates formula and numeric statuses on
  save; numeric checks validate every populated reading against the configured
  bounds. The UI mirrors range/choice/exact-value outcomes and leaves formula
  outcomes pending until the server evaluates them. It saves all ten native
  reading fields, snapshots response configuration on each reading, records
  parameter remarks, and requires every parameter to be complete before submit.
  Evidence attachments remain available from the inspection action bar.
- **Reports** — the only place in the app using `docstatus = 1` rather than
  `!= 2`; filters by **`creation`**, not `report_date`; client-side aggregation,
  no `get_count`.
- **ResponseConfigEditor** — the "Configured choices" rows were keyed
  `` `${index}-${choice.value}` ``, and `choice.value` is the field that row's
  own input writes to. The key changed on every keystroke, so React unmounted
  and remounted the row, destroying the `<input>` and its caret: the field
  took the first character and then lost focus. Now keyed by the row index
  (rows are only appended and deleted, and the children are controlled and
  stateless, so the index is safe and React reuses the DOM nodes on delete).
  The rules suite scans `src/` for the index-plus-value key shape — see
  AGENTS.md invariant 22.
- **Acceptance formulas** — `acceptance_formula` is a **Python expression**
  evaluated by `frappe.safe_eval`, and it must evaluate to **true** for the
  reading to be Accepted. ERPNext builds the variable table in
  `Quality Inspection.get_formula_evaluation_data`
  (`quality_inspection.py:336-347`) from the `numeric` flag alone:

  | `numeric` | variables available |
  |---|---|
  | 1 (numeric readings) | `reading_1` … `reading_10` (floats; an empty reading is `0.0`) and `mean` |
  | 0 (text result) | **only** `reading_value` |

  **The two sets are disjoint.** `reading_1` in a text formula, or
  `reading_value` in a numeric one, raises a `NameError` inside `safe_eval`
  and ERPNext reports *"Row #N: reading_1 is not a valid reading field"* —
  on the **inspection**, days after the formula was written, naming a field
  the user never typed. The SPA sets `numeric` from the response type
  (`formula_numeric` → 1, `formula_text` → 0), so the type alone decides the
  variable set.

  The formula field therefore now carries a **type-aware description**, a
  worked example, and a live warning for a name the type cannot resolve
  (`lib/qualityResponse.js` → `formulaVariables`, `formulaUnknownVariables`).
  The response-type select also describes what each type asks the inspector
  for, because "Formula using text result" used to be a label and nothing
  else.
- **The Quality forms show errors AT THE FIELD, with no banner underneath.**
  Every failing field is on screen (the details strip force-opens on the
  error count), so a banner below repeating the same sentence says it twice
  on one screen — which is what *"Template is required"* looked like after
  pressing "Start inspection". The four Quality forms (inspection, parameter,
  template, parameter group) therefore have **no `FormErrorSummary` at
  all**: the field carries the message, and a server error is a toast. The
  rules suite asserts that none of them render one, so the banner cannot
  creep back in.
  The one message that is not a field error — *"complete every parameter
  before submitting"* — is a **toast**, because the Submit button lives in
  the fixed bottom toolbar and a banner at the top of the page would be
  several screens above the button the user just pressed. The form also
  jumps to the first unanswered question.
- **One hub tile per inspection type** (added 2026-10-21) — the Quality hub
  had a single "Quality Inspection" tile, so the inspector had to find the
  right list before they could start, and the three types are genuinely
  different jobs. It now has three, each opening that type's list:

  | ERPNext value | Tile | Route |
  |---|---|---|
  | `Incoming` | **Receiving Inspection** | `/quality/inspection?type=Incoming` |
  | `Outgoing` | **Final Inspection** | `/quality/inspection?type=Outgoing` |
  | `In Process` | **In-Process Inspection** | `/quality/inspection?type=In%20Process` |

  The **tile names are business language, not ERPNext's values** — "Outgoing"
  on a phone tells an inspector nothing about what to do, "Final Inspection"
  does. The values behind them are ERPNext's, unchanged.

  The type rides in the **query string**, not a path segment:
  `/quality/inspection/incoming` would be swallowed by the existing
  `/quality/inspection/:name` route and read as an inspection NAMED
  "incoming". The list reads `?type=`, applies it as
  `["inspection_type", "=", type]`, offers it as a filter (so the user can
  widen to all types from inside), and **keeps the URL in step** — so a
  reload or a shared link shows the same list. React Router does not remount
  the list when only the search params change, so an effect copies the URL's
  type into the filter state; without it, going from one tile's list to
  another's would show the old type under the new tile's name.

  There is **no "All Inspections" tile** — the sidebar's "Inspections" item
  still reaches the unfiltered list, so nothing is lost and the hub does not
  grow to eleven tiles.

  The ERPNext values live in **one module** (`lib/inspectionTypes.js`),
  because four places need them — the form's select, the list's row label,
  the list's filter and the hub's tiles — and they were being written out
  separately, so a fix to one would not reach the others.

  **The reference type is shown, and the filter is scoped to it.** The
  reference NAME alone is ambiguous — `PR-00042` and `PI-00042` look alike,
  and the reader has to know *which kind* of document the inspection is
  against — so the row carries `reference_name · reference_type`. The filter
  offers only the reference types that belong to the scoped inspection type:
  Incoming → Purchase Receipt / Purchase Invoice / Subcontracting Receipt,
  Outgoing → Delivery Note / Sales Invoice / Stock Entry, In Process → Job
  Card. An "Incoming" list offering "Delivery Note" is a filter that can
  only ever come back empty, and an empty list reads as "there is nothing
  here" rather than "that combination is impossible".

  That mapping is a **quality convention, not an ERPNext rule** —
  `reference_type` and `inspection_type` are two independent Selects and
  ERPNext enforces no relationship between them. The one place it does
  couple them is `if self.inspection_type == "In Process" and
  self.reference_type == "Job Card"` (`quality_inspection.py:67`).

  **The Quality hub is three SECTIONS, not one flat grid** (2026-10-21) —
  the numbers, the work, and the setup the work is built on. A flat grid of
  ten tiles made the relationship invisible: a parameter template looks like
  a report until you know what it is. In the user's order:

  | Section | Tiles | Columns |
  |---|---|---|
  | **Reports** | Quality Reports | 1 (full width — one tile reads better whole than as a lonely quarter) |
  | **Actions** | Receiving / Final / In-Process Inspection, Non-Conformance, Corrective Action | 3 |
  | **Master configuration** | Parameter Groups, Inspection Parameters, Quality Templates, Quality Procedure | 4 |

  The hub uses the app's own `components/Section.jsx` — the same pattern the
  Store hub already uses — and `ModuleGrid` grew an optional `cols` prop
  (default **4**, so every other hub is untouched). `ModuleGrid`'s
  `gridCorners` breakpoints are now **derived from the same `columnCount`**
  as the grid class: they used to be a separate array beside the class
  string, and the two could disagree. The rules suite asserts the derivation
  rather than comparing two lists.
- **A wrong entry in `config/doctypes.js` kills a whole list.** `GenericList`
  does **not** meta-validate the fields the config names, and a field the
  doctype does not have fails the **entire query** — so one wrong name takes
  the list down, and the error names a *column* rather than the config entry
  that is wrong. Three such entries had quietly killed the "Non Conformance"
  (`date`), "Quality Procedure" (`procedure_scope`, `is_active`) and
  "Corrective Action" lists.

  `GenericList` now **drops** a configured column or search field the
  doctype does not have, and logs which ones it dropped. An unreadable
  meta resolves to **null = unknown**, and unknown must NOT be treated as
  "this doctype has no fields" — a permission blip would otherwise strip
  every column. The meta is fetched once per doctype and **shared** between
  the filter chips and the query, so the guard costs no extra request.

  **"Corrective Action" is not a doctype** — it is a Text Editor field on
  "Non Conformance". ERPNext's CAPA doctype is **"Quality Action"**
  (`corrective_preventive` distinguishes corrective from preventive). The
  hub's tile pointed at `resource/Corrective Action` and was answered
  "DocType Corrective Action not found".

  The config's columns can only be checked against ERPNext's real doctypes
  on a site where the apps are installed, so the audit is a script over the
  apps' `doctype/*/*.json` — read each entry's `titleField`,
  `subtitleField`, `metaField`, `statusField` and `searchFields` and check
  them against that doctype's fieldnames (`name`, `modified`, `docstatus`
  and the other implicit fields count as present). The rules suite cannot
  reach the apps, so it asserts the *guard* instead.
- **The inspection screen** (reworked 2026-10-21) — the one screen a user
  spends real time on, and the one used on a phone as much as on a desk. It
  is now a **question paper on ONE surface**: there is no screen to move to
  between steps.

  - **The details are a collapsible strip**, not a screen, and it closes
    differently in the two cases:
    - **A NEW inspection closes BY HAND** — a **"Start inspection"** button
      at the foot of the strip. The last field being filled is not the user
      saying "the header is done", and a strip that vanishes under them
      mid-edit is worse than one they close themselves. The button collapses
      the strip **in place** — it does not navigate, because a Start *screen*
      is what broke the flow in the first place. Clicking it with a detail
      still missing marks the missing ones and focuses the first, exactly as
      Save does, rather than silently doing nothing.
    - **An EXISTING inspection closes ITSELF.** It was started when it was
      created, and the strip is there for the user who needs to change
      something — so it starts collapsed, and re-collapses when the details
      are complete again.
  - **The paper waits for the details.** The header is not a preamble: the
    item and the reference are what the readings are about, and until they are
    there the inspection cannot be saved at all. So while the details are
    incomplete the rail and the questions are not rendered, and the strip
    holds the screen; the paper arrives with the hand-off. "Complete" is
    the same `requiredFields` check the Save button uses — the fields
    ERPNext marks `reqd` on the doctype (`quality_inspection.json`:
    `item_code`, `inspection_type`, `reference_type`, `reference_name`,
    `sample_size`) plus the template.
  - **The rail** — one numbered chip per question plus a chip for the
    review, `sticky top-0` inside the app's scroll container (`<main>`; the
    sidebar is `fixed`, so `main` is the scroller and a sticky child pins
    directly below the app header). The chip's FILL is the answer state and
    its OUTLINE marks the current question — two separate devices, because a
    current question that was rejected must still look rejected.
  - **One question at a time**, in a centred column, with ONE large input
    (`h-12 text-lg`, centred) — a number typed with one thumb deserves a
    bigger target than the app's default `h-8` field. Enter advances, and in
    a multi-reading question it advances to the next empty reading. Choices
    do **not** auto-advance: a number input is "complete" after its first
    digit, which is exactly the skip the paper exists to remove.
  - **The review is the position AFTER the last question**, not a separate
    screen — so it is one tap from the rail. It carries a `StatRow` of
    `StatCard`s (Questions / Answered / To do / Verdict), every question with
    what was answered and its verdict, and a row you can tap to jump back.
    The question list **scrolls inside itself** (`max-h-[40vh]`, `md:max-h-[55vh]`,
    `overscroll-contain`), so a review of forty questions does not turn the
    page into a ten-screen scroll.
  - **Submit lives in the PageToolbar** — the fixed bottom bar — and is also
    offered in the review's content. The toolbar is the GUARANTEE: a button
    at the bottom of a scrolling page is exactly the one that goes missing on
    a phone, and the toolbar cannot be scrolled away. The review's own button
    is the obvious next step on a desk. This is the app's convention
    everywhere else (`GenericForm`, the plate-offcut form, the template
    form all put Save/Submit in the toolbar), and the review was the only
    page whose primary action lived only in the content flow.
  - **The answers are kept** so the user can walk away and come back:
    `lib/inspectionDraft.js` is an in-memory store kept deliberately OUTSIDE
    React (a context at the app root would re-render the whole tree on every
    keystroke). The inspection list subscribes to it and shows a "Continue
    your inspection" panel; resuming lands on the **exact question the user
    left on**, not on a blank form.
  - **Changing the template asks first** — it replaces the whole question
    set, so every answer entered against the old one goes with it.
  - The completion and status rules live in **`lib/inspectionProgress.js`**
    (`parameterStatus`, `isParameterComplete`, `summariseInspection`,
    `overallStatus`), and the rail's per-question state and the summary's
    answer text live in **`lib/inspectionPaper.js`** (`questionStates`,
    `describeAnswer`, `paperCanSubmit`). They are business rules that fail
    SILENTLY, so the rules suite asserts them.
  - A formula reading the user has filled in is **"answered", not
    "accepted"**: the formula is evaluated by the server, so the browser
    cannot know whether it passed, and claiming otherwise would be a verdict
    the browser never earned.
- **Parameter Group** (added 2026-10-21) — the master behind
  `Quality Inspection Parameter.parameter_group`, which the SPA could only
  *pick* before: the parameter form's `LinkField` searched the doctype, but
  nothing could create, rename or delete one, and a typo in a group name was
  unfixable without leaving for the ERPNext desk. It now has its own screens
  at `/quality/parameter-groups` (list + form), a hub tile and a sidebar
  child. `lib/qualityParameterGroup.js` holds the pure rules and the rules
  suite asserts them.

  The doctype has **one field**, `group_name`, declared
  `autoname: "field:group_name"`. Two consequences, both silent:

  1. `name === group_name`.
  2. **Editing the name does nothing.** `frappe/model/base_document.py:1027-1033`
     (`_sync_autoname_field`, called from `_validate_data_fields` inside
     `validate()`) overwrites `group_name` with the stored `name` on every
     save. A PUT carrying an edited `group_name` answers 200 "saved" and
     keeps the old value.

  So the form shows the name **read-only** and changes it with a **rename**,
  not a save: `frappe.client.rename_doc` (`frappe/client.py:266-273`) takes
  `doctype` / `old_name` / `new_name` — *not* `old` / `new`, which are the
  internal `frappe.model.rename_doc.rename_doc` spellings and produce a
  `TypeError` instead of a rename. Frappe then rewrites every
  `Quality Inspection Parameter.parameter_group` that pointed at the group
  (`frappe/model/rename_doc.py:169-170`, `update_link_field_values`), so a
  rename cannot orphan a parameter.

  **Delete is guarded, not offered-and-refused.** A group that parameters
  still reference is rejected by Frappe (`check_if_doc_is_linked` →
  `LinkExistsError`), so the form counts the references first and disables
  Delete while the group is in use. A usage count that could not be
  established is treated as "in use" — fail closed — because a wrong count
  would re-enable a button that is guaranteed to fail.

  **The name input's value and its writer must be the same state.** The form
  once rendered `doc.group_name` while its `onChange` wrote `renameValue`:
  the field was editable, every keystroke was accepted, and nothing appeared
  on screen. `groupNameFieldState` in `lib/qualityParameterGroup.js` now
  names the bound state ("doc" or "rename") so the pairing is assertable,
  and the rules suite pins it for all four mode combinations.

### 7.9 HR / Sales / Purchase

Structurally identical tile hubs. `Attendance` and `Salary Slip` have no
`createRoute` (list-only). Tiles marked `nativeForm` hand the user out to ERPNext
desk in a new tab. **No `hasModuleAccess` check inside these hubs** — see §5.

---

## 8. The ten cross-cutting rules

Each exists because of a specific Frappe footgun. Breaking one fails *silently*.

### 8.1 Never `POST` to update a document

`POST /resource/<dt>/<name>` routes to `execute_doc_method`, which raises
`KeyError: 'run_method'`. Updates **must** be `PUT`
(`lib/docTransition.js:8-17`, `:218-222`).

The single exception is `useStockEntry.js:343-345`, which deliberately POSTs
`{run_method:"submit"}` — correct for that route.

### 8.2 A Workflow doctype never offers the plain Submit

`validate_workflow` only compares `workflow_state` before/after. A plain
`frappe.client.submit` passes validation and lands at `docstatus=1` **while still
in the workflow's first state** — the approval step is skipped with no error.
Use `apply_workflow` (`docTransition.js:19-25`).

Hence `resolveForwardActions` (`:168-198`) requires `workflowChecked && !hasWorkflow`
before showing Submit.

### 8.3 `workflow_state` exists only if a Workflow is configured

Requesting it otherwise fails the **entire query**. Every approval query is
meta-validated first via `approvalMeta.js`, and `pickFields` drops it when
absent.

**`resource/DocType/<dt>` is the WRONG meta source for this field, and using it
fails silently.** That endpoint serialises the DocType document — its
`tabDocField` rows. A Workflow's state column is created as a **Custom Field**
(`Workflow.on_update` → `create_custom_field_for_workflow_state`,
`frappe/workflow/doctype/workflow/workflow.py`), so `frappe.get_meta()` reports
it and REST does not (Quotation: 138 fields runtime vs 126 over REST). A client
that validates `workflow_state` against REST meta therefore concludes the column
is absent *every time*, drops it, and falls back to ERPNext's own `status` —
which sits at "Draft" for the whole approval because these Workflows carry no
`update_field`. That is exactly how a Quotation in "Waiting For Approval"
rendered as "Draft" with every suite green.

So the fieldname comes from **`api.py:get_doctype_workflow_meta`**, which reads
it off the Workflow document (it is not always `workflow_state` — the IMS
workflows use `status`/`compliance_status`) and returns it **only after**
confirming `frappe.get_meta(doctype).get_field(fieldname)`. `approvalMeta.js`
merges it with `withWorkflowField`, so `pickFields`, `resolveStatusField`,
`getApprovalStates`, `ApprovalListPage` and `GenericList` all see a field list
that still cannot name an absent column. `GenericList.doctypeMeta()` goes
through `getApprovalMeta` for this reason — its own `resource/DocType/` fetch
made the guard a permanent no-op.

`hasWorkflow` is the **server's** verdict, not `fieldSet.has("workflow_state")`:
an inactive Workflow leaves its Custom Field behind (`on_trash` only clears the
cache), and inferring "has workflow" from the column's existence hid the plain
Submit on a doctype whose Workflow no longer runs.

**The state NAMES are the other half of that answer.** "Waiting for approval" is
not a value in any DocType schema — it is whatever the Workflow calls the state
a document waits in (`Waiting For Approval` on Quotation/Purchase Order,
`Pending Leave Approver` / `Pending HR Approval` on leave, `Pending Reporting
Manager Approval` / `Pending HR Approval` on attendance). Both the Home card and
the hub tile used to ask for `status == "Pending"`, a value **none** of these
doctypes has, so they read zero however many documents waited. The same reply
therefore carries `pending_states` / `approved_states`, derived by
`_workflow_queues` (`api.py:629`) from the Workflow itself: `doc_status` 0, not
the target of a "Reject" transition, and not the entry state `states[0]` unless
that state's own outbound verb is approve/reject/verify (Employee starts *in*
"Pending HR Approval"). Approved = the `doc_status` 1 states minus rejection
targets — Expense Claim and Leave Application give "Rejected" `doc_status` 1 —
and callers must also exclude `docstatus = 2`, because a cancelled document
keeps its workflow state (the site's cancelled PO is still `Approved`).

`get_approval_queues()` counts server-side from those states, and
`lib/approvalQueues.js` is the single client entry point (`getApprovalQueues`,
`queueFor`). `ApprovalListPage.getBaseFilters` now filters the list to
`meta.pendingStates`, so clicking a tile shows exactly the rows it counted.
`STATUS_ONLY_QUEUES` is the one escape hatch: Overtime Log has no Workflow and
its outcome is a plain `status` Select.

### 8.4 Probe failure ⇒ "no workflow", never the reverse

`getWorkflowActions` failure degrades to "no workflow"
(`docTransition.js:36-39`). A permission or network blip must never block a
submit.

### 8.5 Leave Application inverts the normal flow

HRMS `on_submit` refuses `status` of `Open`/`Cancelled`. Without a Workflow, only
the **exact named `leave_approver`** may set it, via `frappe.client.set_value` on
the **stored** document (`leaveApproval.js:5-13, 61-81`).

### 8.6 Unsaved changes hide every forward action

Submit, transitions and leave Approve/Reject all act on the *stored* document, so
all require `!dirty` (`docTransition.js:70-74`).

### 8.7 Fail closed, never open

`RoleContext` defaults + its error path grant only `public: true` modules;
`_can_read` catches `Exception` and returns `False`; route guards return `null`
while loading.

### 8.8 The server is the only security boundary

All client gating is visibility/UX. Frappe enforces write/submit/cancel/delete
and docstatus transitions. The Approvals doctype list and report keys live in
`api.py` **deliberately**, not in JavaScript.

### 8.9 `onChange` on a Link fires only on commit

`LinkField` commits on option pick / clear / blur-with-exact-match
(`LinkField/index.jsx:148-162`). Previously `onChange(txt)` ran per keystroke,
firing chained effects (fetch approvers, employee company…) on every character of
`HR-EMP-00002` and leaving partial text in the document.

Also `searchTerm.js`: **`MIN_SEARCH_CHARS = 2`**, and a term shorter than that
returns `""` — because Frappe answers an empty `txt` with the field's *default
option list*, which is what left the dropdown empty after backspacing.

### 8.10 Preserve document order and names you don't understand

- Workflow **state order is load-bearing** (`states[0]` is the entry state).
- Workflow **transition order is preserved** from the Workflow document
  (`docTransition.js:265-269`) — deliberately not re-sorted, because "reject
  before approve" would hardcode semantics that belong to the workflow.
- Transition dedupe key is `[state, action, next_state]`, not `action` alone — one
  action legitimately routes to two next states from two states.
- Duplicate `Workflow State` rows are **inert** (Frappe takes `state_row[0]`) and
  several are kept on purpose as documentation. Don't "clean them up".
- Unknown workflow **action names render verbatim**; only known verbs get an
  i18n key, so an admin-authored (possibly Arabic) action isn't mistranslated.

---

## 9. Known issues, gaps and dead code

Findings only — nothing here is fixed.

### 9.1 `allow_edit` docstring/code contradiction

`setup/workflows.py:48-52` asserts `allow_edit` is "intentionally omitted" because
GenericForm doesn't implement it, but rows `:63-67` all set it. `create_workflow_if_missing:563-566`
repeats the claim. Either the docstrings are stale or the rows are a regression.
**Resolve before relying on either.**

### 9.2 Workflow gaps

- **Leave Application `Rejected` is terminal** — no transition out. If rejection
  must be reversible, a `Rejected → Draft` (or `→ Pending Leave Approver`) row is
  needed.
- **Attendance Request `Rejected` is also terminal** — `doc_status: 0` with **no
  transition out**, so it's an editable draft with no exit button.
- **Expense Claim has no Cancel** transition and no `Cancelled` state.

### 9.3 Print format gap

`config/doctypes.js:28` points Employee at `printFormat: "Employee Appointment
Letter"`, but **no patch in this app creates that Print Format** and it is not
ERPNext core. `PrintPreview` will fall back to the default format or 404 unless
the record was created manually on the site.

### 9.4 Unreachable code

`ui_documents.py:385-446` — a full second copy of the upload body, after the
`return` at `:383`.

### 9.5 Undeclared app dependencies

`hooks.py:11` sets `required_apps = []`, but the SPA calls:

| Call | App | Fails safe? |
|---|---|---|
| `hrms...department_approver.get_approvers` (`namedApprovers.js:47-48`) | **hrms** | ✅ yes — returns `{approvers:[], error}` |
| `hrms...leave_application.get_leave_details` (`LeaveApplicationForm.jsx:290-312`) | **hrms** | ✅ yes — balance check skipped |
| `shopfloor.api.stock_entry.get_bulk_valuation` (`useStockEntry.js:78-84`) | **shopfloor** | ❌ **no** — `enrichValuation` indexes `valuationMap[i.code]` (`:93`) and throws if the app is absent |

### 9.6 Phantom endpoints

`services/api.jsx:289-339` exports 8 attendance-regularization wrappers calling
REST-style paths with **no Frappe counterpart anywhere**:

`attendance/regularize`, `attendance/records`, `employee/shifts`,
`attendance/validate-punch`, `attendance/preview-punches`,
`attendance/regularization-history`, `attendance/bulk-regularize`,
`attendance/regularization/{id}/undo`

There is no `url_map`/`url_routes` in `hooks.py` and no whitelisted handler. **All
8 are also unreferenced.**

### 9.7 Other dead code

- `utils/weeklyOff.js` (103 lines) — unreferenced; superseded by the
  server-computed `WO` status from `monthly_attendance`.
- `utils/attendanceRegularization.js` (215 lines) — unreferenced pure helpers
  whose companion APIs don't exist.
- `components/Approval/ActionButtons/index.jsx` — no handlers.
- ~~`components/StockEntry/components/HeaderBar.jsx`, `FooterBar.jsx`~~ —
  **deleted 2026-10-13.** Along with `SourceSelector.jsx` and
  `ToastContainer.jsx`, they were unreachable: no file imported any of them.
- ~~`components/dashboard/DashboardHero.jsx`~~ — **deleted 2026-10-14.** It
  rendered a dashboard's own subtitle inside a card directly beneath the top bar
  that already showed the same string from `setHeader`, so every dashboard opened
  with a full-width strip repeating the header and the tiles started below the
  fold. Store and ESS had already dropped it with that reasoning recorded in
  place; the remaining seven dashboards had not, which is why it looked
  deliberate. The nine subtitles it displayed are all still in use — by
  `setHeader`, which is the correct place for them.
- `pages/DemoList/index.jsx` — 4 hardcoded rows, zero API calls; a design-system
  fixture.
- `pages/StockEntry.jsx` (route `/demo-form`) — a field-widget gallery, not Stock
  Entry. The real one is `components/StockEntry/StockEntryPage.jsx`.

### 9.8 Route gaps

Audited 2026-10-13 across every `navigate()` target in `pages/Store/**`.

1. ~~`MaterialRequestForm` navigates to `/store/material-request/<type>/view/<name>`~~
   — **fixed**. It now goes to `/store/material-request/:name`.
2. ~~`DeliveryNoteList` row click and `DeliveryNoteForm` post-save both navigate
   to `/store/delivery/:name`~~ — **fixed.** The route was never registered, so
   both fell through to `/store/:doctype/:name` with `doctype="delivery"`, and
   `GenericForm` put that literal into the resource path. `DeliveryNoteForm`
   already read `useParams()`, so only the registration was missing.
3. ~~`QualityTemplateForm` navigates to `/quality-templates`~~ — **fixed**,
   it now goes to `/quality/templates`.
4. ~~`App.jsx` registered `/quality/templates/:name` twice~~ — **fixed**, the
   duplicate is gone and the suite now fails on any duplicate `path=`.
5. ~~A `path="store/..."` without a leading slash~~ — **already resolved**; no
   route in `App.jsx` lacks one.

Store's own routes are now all live, all reachable, and every `navigate()`,
tile-route and breadcrumb target under `pages/Store/**` resolves to a registered
route (audited 2026-10-13). Two rules came out of that audit:

- Check breadcrumb `path` values too, not just `navigate()`. A breadcrumb is a
  link that quietly 404s.
- A route that merely *pattern-matches* is not necessarily reachable: see item 2
  above. Also check the reverse direction — a registered route with no in-app
  entry point is unreachable UI and should not exist.

### 9.8a Two UI gaps found 2026-10-14

**The Stock Balance toolbar repeated the result count.** The card footer already
renders `Showing 1–20 of 47` through `Pagination`, so the toolbar pill was a
second, weaker copy. Removed — but only after confirming `Pagination:75-80`
still renders the range when `totalPages === 1` (`singlePageWithMeta`); with two
results there is one page, and had that path returned `null` the pill would have
been carrying the only copy of the number. That condition is now asserted by a
direct render of `Pagination`.

**The attendance day popup had no check-in log.** `handleDayClick` sends ONLY a
plain `Present` day to the `CheckinLogs` modal; `Half Day`, `Late`, `Absent`,
`On Leave` and `Missing` all open the *detail* modal, which rendered
`in_time` / `out_time` / `shift` but never the punch log. A half day has real
punches with no route to them from the calendar. It reads as mobile-only because
the calendar cell hides those times below `sm` (`hidden sm:flex`, DayCell:740) —
on desktop the times were already on screen, so only the tap was missing the log.
`CheckinLogs` is now rendered in the detail modal, gated on `att` so leave and
missing days do not fire a request just to render an empty list.

### 9.8b `Employee Checkin` schema was guessed, and guessing is unsafe here

The ESS calendar's check-in popup called `resource/Employee Checkin` directly
with a guessed field list. **Every field was wrong**: `checkin_time`,
`checkout_time`, `status` and `log_date` do not exist. Frappe rejects the first
unknown field with `DataError: Field not permitted in query: checkin_time`, and
since `validate_fields` raises on the *first* bad field, the message named
whichever happened to be listed first -- so it read like a permissions fault, not
a schema one.

The real columns (HRMS version-15): `time` (the punch moment), `log_type`
(`IN`/`OUT`), `device_id`, `shift`, `attendance`. One punch is one row; there is
never a checkout column to pair against.

**Correcting the names in the client would not have been enough**, and this is
the part worth remembering:

```python
# frappe/desk/reportview.py, validate_fields
if df.fieldname in [...meta.get_high_permlevel_fields()]:
    if df.get("permlevel") not in meta.get_permlevel_access(...):
        data.fields.remove(field)      # silently dropped -- NOT raised
```

`time` is `permlevel: 1`. A field that does not exist raises; a high-permlevel
field you may not read is **removed from the result without any error**. So a
wrong guess renders an empty table with nothing in the console. The column
choice has to be server-side and resolved from the live meta, which is what
`get_checkin_logs` does — it reads `meta.has_field` and builds the SQL from the
resolved column.

Also note `log_date`/`checkin_time` genuinely exist on older HRMS, so the
endpoint supports both rather than hardcoding either.

### 9.8c `?employee=null` is a truthy string, and it crashes the endpoint

Shipping the authorised-employee endpoint immediately produced
`DoesNotExistError: Employee null not found` on the ESS calendar, which passes
no employee at all.

Cause: `new URLSearchParams({employee: null}).toString()` is `employee=null` —
the literal four characters. Frappe copies query params into `frappe.form_dict`
as strings, so the endpoint received `"null"`, which is truthy, so
`employee = employee or my_employee` kept it and the next line tried to read a
document named `null`.

Fixed in both places on purpose:

- `get()` in `services/api.jsx` drops `null`/`undefined` before serialising, so
  no optional parameter anywhere in the app can reintroduce it. `""` is
  deliberately preserved — it is a real "no filter" for filter fields.
- `get_checkin_logs` normalises `""`/`"null"`/`"undefined"`/`"None"` for both
  `employee` and `date`. The server half is not redundant: a browser holding a
  bundle from before the client fix keeps sending `employee=null` until it is
  redeployed, and an endpoint that 500s on a plausible caller input is not one
  to trust with anything.

The general lesson: **every query parameter is a string by the time Python sees
it.** A JS `null` is not absent, it is four characters.

### 9.8d Adding the log to a popup that already summarised it duplicated the punches

`Attendance.in_time` / `out_time` ARE the first and last check-in of the day —
HRMS derives them from the check-ins. So adding the punch log to the ESS day
popup (so a Half Day could show its middle punches at all) left the old summary
repeating the log's first IN and last OUT.

Invisible on a Present day, which is one punch in and one out — the summary and
the log show the same two rows and read as "summary, then detail". Obvious on a
**Half Day**, which has four punches: the summary shows 09:00 and 18:00, then
the log lists 09:00, 13:00, 14:00, 18:00. Two of those are duplicates, so the
popup reads as the same in/out twice.

The summary is now suppressed once the log reports rows, and kept when the log
is empty or errored — an `Attendance` row can carry in/out with no check-in rows
behind it (manually entered), and that case must not lose its times. The flag is
tri-state (`null` = loading) so the summary cannot flash for a frame and then
disappear.

Worth recording separately: wiring that required a `onResult` callback from
`CheckinLogs` to its parent, and listing that callback in the effect deps is a
**continuous refetch loop** — an inline arrow has a new identity every render,
so effect → onResult → parent render → new arrow → effect. It is a notification
sink, not a fetch input, and must stay out of the dependency array.

### 9.8e A dialog stacked on a dialog in the Purchase Receipt

Picking a PO line opened `ReceiptLineDialog` **on top of** `ReceiptItemPicker`.
Two overlays to dismiss to return to the receipt, and on a phone the picker list
stayed fully rendered behind the form — so it was not obvious which surface was
being edited, or whether closing the top one would return to the list or to the
receipt.

Replaced with `ReceiptItemWorkbench`: **one modal**, two `<section>`s inside it.
Split into two columns at `md` and up; **one pane at a time below `md`**, with a
Back control, because side-by-side on a phone gives both panes a short scroll
area and pushes the form's primary action under the fold.

It is a dialog rather than an inline panel on purpose. Inline, it grew the
document instead of the surface, so the user scrolled the receipt page to work a
line and lost sight of what they were building — the same problem one level up.
`AppModal` already caps its body at `max-h-[95vh]` with `overflow-y-auto`, so the
two sections get their own scroll and the page stays put.

The invariant worth writing down is **exactly one** dialog: not two (the
original stacking) and not zero (the inline version). What actually enforces it
is **open state, not purpose**: the line dialog is
`show={!!editingRow && !pickerOpen}` and is **not** gated on `fromPo`.

Gating it on the purpose instead — `{fromPo ? null : <LineDialog/>}` — looks
correct and ships a dead Edit button. On a PO receipt the tray's Edit button
sets `editing`, and the only surface reading `editing` for that purpose is the
workbench, which is closed at that moment, so it renders `null`. The user clicks
Edit and nothing happens. Both surfaces stay in the tree; only one may be open.

Two things worth keeping:

- The pane switch is **CSS**, not `useIsMobile`. A JS breakpoint holds a stale
  render across a resize that the stylesheet has already honoured.
- The pane reset happens in a `close()` wrapper rather than in an effect keyed on
  `show`. The parent keeps `editing` set across a close, and a render-driven
  `setState` in an effect cascades.

`ReceiptLineForm` now holds the fields, shared by the workbench and the tray's
Edit dialog — otherwise the measured-total and derived-factor logic would exist
twice and drift. The tray Edit dialog survives because that row is already on the
receipt and has no picker behind it, so it never stacks.

### 9.8f Material Requests: the project and Required By belong on the header

The form used to carry the Project field on **every item row** except
production. Picking it per row meant re-reading the same bill of materials once
per line to transcribe a list the server already knows.

The worse consequence is disagreement: two rows could name two different
projects on one indent, so a single Material Request would request material for
both. `validate_with_previous_doc` cannot catch that — it compares each row
against the *source document*, never rows against each other.

Project is now a header control for **every** purpose. An explicit header change
copies the project onto every row, but a row keeps its own Project field so it
can still name an exception. Existing rows keep their stored values when the
document is opened; only a header change overwrites them. Clearing the header
drops the project from every row but keeps the items.

Only a **production** request also explodes the project's BOM into the item
list:

- **Additive.** Rows that already carry an item are left alone and BOM lines
  already on the indent are skipped, so re-picking the project cannot discard
  work or duplicate a line. One spare empty row is kept at the end.
- **Outstanding, not required.** Quantities prefill with the gap
  (`outstanding_qty`, falling back to `required_qty`). Prefilling the full BOM
  quantity is how duplicate indents happen.
- **A visible note says what happened** (`filledFromBom` / `allPresent` /
  `noBom`), because rows appearing from nowhere otherwise reads as either a
  failed BOM read or an empty project.

The other purposes copy the project only. Their row item picker still offers the
project's BOM because `loadProjectItems` is called for every purpose, but the
whole BOM is not added automatically.

`loadProjectItems` now **returns** the loaded entry. `handleHeaderProjectChange`
used to `await loadProjectItems(next)` and then read `projectItems[next]` from the
render that started the request — on a first pick that state was still empty, so
the “fill from BOM” path silently added nothing. A monotonic request id also
stops a slow response for project A from appending A's lines after the user has
picked project B.

**Required By is global in the same way.** Changing the header date rewrites
every item row and any line being composed in the add-item modal; new rows
default to it. A row's date stays editable afterwards. `Material Request
Item.schedule_date` is `reqd: 1` even though the header `schedule_date` is
optional (`material_request_item.json` / `material_request.json`), so clearing
the header date blanks every row and the form reports
`store.validation.scheduleDateRequired` before the save rather than letting a
MandatoryError name nothing.

Two ERPNext details this had to respect:

- `project` lives on the **item row**, never the header, so the form-level value
  is copied onto each row and stripped back out before the save. Material Request
  has no header project column, and posting one would send a key with no column
  behind it.
- On edit the header project is recovered from the first row carrying one.
  Without that an existing indent opens with an empty box, and clearing it would
  silently blank every row.

`isProductionRequest` reads `doc.material_request_type === "Manufacture"`, not
the route purpose: the shared `/store/material-request/:name` edit route has no
`:purpose` segment.

### 9.8g `dashboard.quickAccess` was never rendered at all

"Quick access to all modules" existed as `dashboard.quickAccess` in all three
locales and was referenced by **no component** — not even the hero, which used
`dashboard.subtitle` (the same English text). So removing the hero did not make
it dead; it already was. Removed from `en`/`hi`/`ar`, and since it was the last
key in its object the preceding line lost its trailing comma too.

### 9.8h Serialised + weighed: the serial count is a STOCK quantity

For a serialised item, `erpnext/stock/serial_batch_bundle.py` creates one
`Serial and Batch Entry` per serial — `qty` defaults to `1` — and then asserts
the bundle total equals the Stock Ledger Entry's `actual_qty`:

```python
"qty": self.sle.actual_qty,
...
if flt(sn_doc.total_qty, precision) != flt(self.sle.actual_qty, precision):
    "Total qty ... is not equal to Actual Qty ..."
```

`sle.actual_qty` is in **stock UOM**. `get_valid_serial_nos` in
`erpnext/stock/utils.py` throws when the serial count does not match the qty it
is handed.

So a Kg-stocked, serialised item takes **one serial per Kg**. 10 Nos weighing
12.5 Kg would require 12.5 serials — impossible, and the save fails with a
message that never mentions serials. "One serial per piece" is not expressible.

That makes a **whole `stock_qty`** mandatory for a serialised line *even when the
UOM itself permits fractions*. `must_be_whole_number` is a property of the UOM
and cannot express it, so `validateSerials` carries a separate whole-number gate
and reports it before the count gate — asking for "13 serials" against a
quantity that cannot exist would send the user hunting.

Per-serial weight and price are derived, not stored: no weight field exists on
`Serial No`, `Serial and Batch Bundle` or `Serial and Batch Entry`, and
`incoming_rate` / `Serial No.purchase_rate` are `read_only` / `no_copy`. The form
shows them read-only — one stock unit and the row rate.

Auto-generation works when the Item has a `serial_no_series`
(`serial_batch_bundle.py:187` checks `has_serial_no and not serial_no_series`),
and the same pattern covers batches via `create_new_batch` +
`batch_number_series`. `get_item_uom_options` now returns all five flags; the
suite asserts the endpoint contract, because the JS rules are inert without them.

### 9.8i The conversion was real but invisible

Asked for a UOM selector on the Purchase Receipt, the right answer turned out to
be that the calculation already existed and was simply not shown.

A production receipt against `PUR-ORD-2026-00386` is written in **Nos** on a
**Kg**-stocked item. `purchase_receipt.py:315` puts `uom` in `compare_fields`, so
the received UOM is correctly locked — it must equal the PO line's. But
`conversion_factor` is **not** compared, so the factor is free and already
derived from the measured total. The gap was presentation: the factor sat in a
derived panel two fields down and read as a number rather than as the
relationship the user had just entered.

`conversionPreview()` now renders `1 Nos = 2.54 Kg` above the quantity field,
plus `10 Nos = 25.4 Kg` once both figures are in. It is unit-agnostic — the target
comes from `info.stock_uom`, asserted against both Kg and Ltr.

**A UOM selector would have been worse than nothing**: it would have offered a
choice that ERPNext rejects at save with *"Incorrect value in row N: UOM must be
equal to 'Kg'"*. The lock hint now explains that, and that the fix is to raise
the PO in the unit you want to count in.

Two real traps found while building it:

- `Number.isFinite(Number(x))` does **not** detect a missing value — `Number(null)`
  is `0`, which is finite. The first version of the helper used it and rendered
  **"1 Nos = 0 Kg"** on every unweighed line. Caught by an assertion; the guard is
  now `x == null` before any numeric coercion.
- The stock unit must come from `info.stock_uom`. Hardcoding `Kg` works on the
  one item we can see and silently misreports every litre-stocked item.

### 9.8j The purchase order's conversion factor was thrown away

Live `PUR-ORD-2026-00386`: `10 Nos → 10000 Kg`, `conversion_factor 1000`.
`make_purchase_receipt` returned all of it. `pickLine` kept `stock_qty` and
hardcoded `conversion_factor: 1`, so the row contradicted itself, and because
`buying_controller.py:517` recomputes `stock_qty = qty * conversion_factor`, an
unweighed delivery booked **10 Kg instead of 10,000 Kg — silently**.

The escape was to make `measured_total` mandatory, which blocked any delivery
without a weighbridge. That was trading one silent bug for a hard stop.

The fix inverts it: the PO factor is a valid default (`conversion_factor` is
never in `compare_fields`), and a weight becomes an override. `stock_qty` is
derived from the factor on every edit rather than copied, and `conversionBasis`
tells the user which number they are looking at.

Three traps recorded:

- **`conversion_source`, not a magnitude test.** `1 Nos = 1 Kg` is legitimate
  for a light item, so "is the factor 1?" cannot mean "is it missing?".
- **`applyQuantity` is a separate path.** `applyMeasuredTotal` needs a total, so
  a bare quantity edit through it left `stock_qty` at the old value: 10 → 12 Nos
  still posted 10,000 Kg.
- **A PO factor of 0 must be rejected.** `TEST-KG-NOS` carries `0.0` on its Nos
  row because the real factor is a measurement; a truthiness test would accept
  it and derive a factor of 0.

Also settled on this data: serials for a weighed item are unusable. `stock_uom =
Kg` plus `has_serial_no = 1` means one serial per kilogram — 10,000 for that PO
line. The decision is to set `has_serial_no = 0` on weighed bulk items, which is
config only: `get_item_uom_options` already reports the flag and `needsSerials()`
keys off it, so the serial UI disappears with no code change.

### 9.8k Receiving part of an order, and deliveries that do not match their rate

Asked what happens when one sheet of ten is received, and when that sheet weighs
something other than the ordered rate.

**Partial receipt is legal and common.** `purchase_receipt.py` `status_updater`
writes `Purchase Order Item.received_qty` from `Purchase Receipt Item.received_qty`
with `target_ref_field: "qty"`; `overflow_type: "receipt"` governs only
OVER-receipt. Receiving 1 of 10 books 1000 Kg at the ordered rate and leaves 9
outstanding. But the row opens holding the full outstanding quantity, which reads
as mandatory — so the quantity field now states what is outstanding and says
that reducing it keeps the rest open.

**A per-line factor handles a differing sheet weight fine.** One sheet at 1200 Kg
sets the factor to 1200 for that line alone. Sheets of different weights on one
line collapse to an average, and that is not a correctness loss: `qty * factor`
reproduces the weight the user typed regardless. What it loses is per-piece
identity, which only matters when serials are on — and weighed bulk items have
them off.

**What a single factor cannot catch is a slip**: the whole delivery's weight
typed onto one sheet's line. That books silently and *correctly* for the wrong
quantity, which is the worst kind of wrong. `conversionDriftSuspicious` warns at
≥2× or ≤0.5× the ordered rate.

The boundary caught me: with `>` instead of `>=`, a clean doubling — the single
most likely slip — sat exactly on the threshold and warned about nothing.

### 9.8l The attach surfaces: a Done button that never submitted, and a dialog parked on the wrong page

Three defects, one theme: the attachment feature existed but you could not see
it or could not finish through it.

**The pre-submit dialog looped.** `AttachDialog`'s footer was Skip ("Submit
without attaching") + a prominent **Done** that only called `onClose` — while
the comment above the call site asserted the opposite ("closing the dialog
without skipping submits"). Purchase Receipt and Plate Offcut both opened the
dialog from their Submit handlers, so the flow was: Submit → dialog → attach →
Done → untouched draft → Submit → dialog, forever; only the ghost Skip
submitted. The footer is now mode-driven: with `onSubmit` (the pre-submit
paths) it is **Cancel + Submit** — Cancel/X/Esc abort the step, Submit with
zero files is the no-camera escape hatch that Skip used to provide — and
without `onSubmit` (browse mode) a single Done. `onSkip` is gone entirely; the
suite asserts no call site can resurrect it.

**Attach had no visible affordance.** It appeared only mid-Submit (PR/Plate),
post-submit (Stock Entry), or — for Quality Inspection — nowhere a user would
look. Every one of those forms now carries a header **Attach** action on a
saved document (PR/Plate/QI: any saved doc, draft or submitted; Stock Entry:
while the post-submit `attachTarget` is held, since that page has no edit
mode). Leave Application and Expense Claim got the same action **gated
`isEdit && !isSubmitted`**: an ESS user's write on their own document ends at
submit, so an ungated button there can only fail at `_require_write`.

**Quality Inspection's attach lived on the Quality *report* page**, launched by
clicking a "recent failures" row, because the code it was written into carried
the comment *"Quality Inspection has NO form in the SPA — only this list"* —
and the comment outlived the form it justified (`/quality/inspection/:name`
exists). The dialog is on the InspectionForm header now; the report's failure
rows navigate to the inspection instead.

**Leave Application and Expense Claim are now in
`DOCUMENT_ATTACHMENT_CONFIG`** (`LEAVE_PROOF` / `EXPENSE_BILL`, pdf/jpg/png,
5 MB) — that dict is the authorisation allow-list, so before this change
`get_attachment_config` refused both doctypes outright. Attachments are
doc-level (the `File` model links to the document, not a child-table row), so
an Expense Claim gets one panel per claim, not a bill per expense row.

**The whitelist audit now parses `ui_documents.py` too.** It covered `api.py`
only, which is exactly how the "is not whitelisted" failure shipped with the
suite green — the eight endpoints in `ui_documents.py` were decorated by hand,
and nothing would have caught a ninth that was not.

### 9.8m Every placeholder in the app was dead, and the attach flow became two-step

**i18next's default delimiters are DOUBLE braces** (`{{var}}`); this corpus was
written with single braces throughout (`{doctype}`, `{mb}`), and
`i18n/index.js` only set `escapeValue: false` — never the delimiters. So every
interpolated string in the app rendered its placeholders **literally**: the
operator saw "Documents — {doctype}" and "5 MB max · {ext}" in the attach
dialog. The `ops.json` module was the mirror image: its `{{var}}` strings DID
interpolate, which is why the split was never noticed — half the corpus worked
and half did not, and both looked plausible in code review. The fix narrows the
delimiters to single braces (`prefix: "{", suffix: "}"`) and converts the 628
`{{var}}` occurrences in the locales to `{var}`, so the corpus is now one
style. The rules suite asserts **both halves** — the config AND that no `{{`
survives in any locale file — because either half alone silently breaks every
placeholder, and storecheck renders the dialog title end-to-end and asserts
"Documents — Purchase Receipt" arrives interpolated.

**The attach flow is now two-step: pick, then name.** Selecting files only
STAGES them; each staged file shows an inline name + remark row and uploads on
confirmation. Three things forced this:
- a custom file name is operator input that lands in a stored `File` name, and
  with a multi-select there is no single file "the name" could belong to;
- `capture` and `multiple` **fight** on one input, so the camera is a separate
  single-shot input (`capture="environment"`) beside the multi-file one —
  shown when the type accepts **any** image (`acceptsPhoto`, `.some`), not
  only when every extension is one. The strict "all extensions are images"
  rule hid the camera from every type that also allowed a PDF, which was all
  of Purchase Receipt, Expense Claim and Leave proof: precisely the surfaces
  where a phone at the point of work does the capturing;
- nothing may upload on selection alone — the old instant-upload left the
  typed name with nowhere to go.

The name the operator keeps or types is sent as the STEM only:
`upload_document` re-basenames it, strips control characters and separators,
caps it at 80 chars and re-attaches the server-owned `[TYPE_KEY]` prefix, the
collision-proof sequence and the validated extension. The prefix is
**never** user-settable — `list_document_attachments` and
`delete_document_attachment` PARSE it (`DOCUMENT_KEY_PATTERN`) to decide which
feature a stored file belongs to, so a user-supplied prefix would orphan a
file from both. Display strips the `[KEY]N-` machinery (`displayName`); the
raw `[LEAVE_PROOF]3-IMG_0001.jpg` is not something a user named. Staging is
an **inline block, never a nested modal** — the store module's
exactly-one-dialog invariant applies to this surface too.

**Core `File` has no `description` column.** The remark first SELECTed one and
every `list_document_attachments` call died on the deployed site with
OperationalError 1054 (`Unknown column 'description' in 'SELECT'`) — the
panel could not even list files. There is no free-text column on File to
borrow and this app adds no custom DocTypes, so the remark rides a **Custom
Field** (`ui_remark`, Data 140) created by
`patches/v1_0/add_file_ui_remark_field.py`, registered under
`[post_model_sync]`. Both endpoints guard on
`frappe.db.has_column("File", "ui_remark")`: a site that has deployed the
code but not yet run `bench migrate` attaches and lists **minus the remark**
instead of 500ing — the guard's failure mode is a lost remark, never a dead
panel. The rules suite asserts the patch registration, because an
unregistered patch fails silently in the other direction: the column never
appears and every remark is dropped for ever with no error anywhere.

### 9.8n Adding a Purchase Receipt item asked for two clicks and two screens (fixed 2026-10-31)

**The add flow.** Picking an outstanding PO line used to land on a reduced
"received qty only" pane inside the workbench, behind an `selectionOnly` flag
that the Purchase Receipt form passed for every add-mode render (`!isEdit`).
The reduced pane could not hold the per-UOM rate, the chargeable qty or the
weighing fields, so reaching them meant closing the workbench and re-entering
through the tray's Edit dialog — a second click and a second surface for the
very same "fill in this item" job, which read as two screens for one add.

**The fix.** The add flow now renders the FULL `ReceiptLineForm` for the picked
line inside the single workbench surface; the reduced pane is gone and the
`selectionOnly` prop is gone with it. Selecting an item and filling in its
details (received qty, conversion/weight, per-UOM rate, chargeable qty,
warehouse) now happens on one screen — the list pane is the only thing that
changes on a pick, via the pane swap, not the depth of the form. The free-entry
add path (blank row + line dialog) already asked for the item and its details on
one surface and is unchanged.

**Guards.** The rules suite gained the assertion that the add flow renders the
full line form and never a reduced pane, so the two-screen regression cannot
silently come back.

**The desk-UI net-amount zero.** A Purchase Order created from the Frappe Desk
(that renders through `erpnext_ui/public/js/uom_pricing_desk.js` per Item) leaves
`custom_chargeable_qty` blank, so `_apply_uom_pricing` priced the line from the
resolved baseline / measurement. When neither was usable the resolved chargeable
quantity was non-positive and the line amount came out **zero** — the operator
had filled qty and rate, but an un-filled Chargeable Qty netted nothing. The
resolution in `get_pricing_line` now falls back to the document quantity when no
human value and no usable baseline exists, so a priced line still amounts to
rate × qty.

**Desk estimate display.** `uom_pricing_desk.js` now resolves the estimated
chargeable quantity per item row (`calculate_uom_pricing_line`) and seeds it
into the row when Chargeable Qty is left blank, so the desk shows the estimated
value for the line instead of leaving it empty.

### 9.8o The UOM pricing estimate crashed on a blank Chargeable Qty (fixed 2026-11-01)

**The crash.** A `POST /api/method/erpnext_ui.api.calculate_uom_pricing_line` for
the Purchase Order form (`Form/Purchase Order/NLPO-2026-00015`; item
`TEST GENERIC ITEM LTR`, `rate_per_uom: 240210000`, `doc_qty: 1, side: buying`)
answered with `ValueError: could not convert string to float: ''` out of
`uom_pricing.get_pricing_line`, so the desk estimate / live preview for the line
could not resolve a chargeable quantity at all.

**The cause.** The user-value branch only tested `is not None` before handing the
measurement to `float()`. A blank measurement (`""`) slipped past that check,
reached the unguarded `float("")`, and raised the raw conversion error — the
"fall back to the calculated baseline / document quantity" resolution never ran.

**The fix.** A blank measurement is now treated as *not entered* (the same as a
`None` one) and falls through to the calculated baseline, or to the document
quantity when no usable baseline exists; a measurement that is *present* but
invalid still raises the friendly `Chargeable quantity must be positive and
finite.` (`get_pricing_line` strips before testing and guards the parse). The
rules suite asserts the guard so the unguarded `float()` cannot come back.

**The desk read-only estimate.** With the crash fixed, the desk's estimate
(`uom_pricing_desk.js`) now presents the resolved estimate in the Chargeable Qty
row field as a **read-only** figure (`set_row_field(frm, row, false)` after
seeding) instead of letting the seeded value read as an operator entry, and the
`custom_chargeable_qty` handler re-enables the field when the operator enters
their own value — so the estimate is shown, and still overridable.

### 9.8p Per-UOM pricing with no entered Rate per UOM now errors (fixed 2026-11-01)

**The silent fallback.** When the UOM pricing feature was enabled for an item but
the operator had not entered a Rate per UOM, `_apply_uom_pricing` silently fell
back to the row's standard rate (e.g. a net price carried from the last purchase
or an ordered rate) and netted the line anyway — no error, no confirmation.

**The fix.** The submit-time pricing now raises a clear `ValueError` —
`Rate per UOM is required for item <item> (pricing UOM <uom>)` — when the
resolved pricing is enabled and no Rate per UOM was entered, instead of pricing
on the fallback. Lines whose pricing is not enabled (or with no resolvable rule)
keep the standard behaviour.

### 9.9 Logic bugs

1. **`Quality/entry/InspectionForm` "Submit" calls `handleSave`** — it is a second
   Save (`:224-229`). The `!doc.docstatus` guard is meaningless because `doc` is
   initialised as `{template, item_code}` and `loadDoc` never sets `docstatus`.
2. ~~**`Quality/entry` filter offers `PASS`/`FAIL`**~~ — **fixed 2026-10-21.**
   The filter now submits ERPNext's stored `Accepted`/`Rejected` values while
   badges keep their friendly labels.
3. **`ExpenseClaimList.getStatus` compares `status` to `Approved`/`Rejected`**,
   which live on `approval_status`, not `status` — so approved claims render as
   "Draft". The *form* correctly uses `approval_status`.
4. **`AttendanceRequestList` labels `docstatus = 2` as "Rejected"** — 2 is
   **Cancelled**.
5. **`StockBalance` offers a `company` filter that is not in `fields`** (`:47-68`
   vs `:125-130`) — narrows but never renders.
6. ~~**`useStockEntry.handleScan` fabricates an item**~~ — **fixed
   2026-10-13.** `handleScan`, `addItem` and the mock-fetch branch are gone. The
   replacement is `addItemByCode`, which resolves a real code through
   `search_link` and `get_item_details`; nothing invents an item any more.
7. ~~**SourceModal's `qcDone` checkbox is never read**~~ — **fixed
   2026-10-13.** `SourceModal.jsx` is deleted outright. `GetItemsModal` offers
   only sources that are real for the selected purpose and maps documents through
   ERPNext, so there is no unreachable QC branch left to expose.

### 9.10 QC calculation caveat

`updateReading`'s tolerance check is **centred-deviation, not a min/max range
check**: `target` is the midpoint, so a reading at either spec limit yields 0%
deviation and **passes**. `tolerance` is **hardcoded to 5** in both the load path
and the template-change path. A `target` of 0 yields `Infinity`/`NaN`.

### 9.11 Repeated code (consolidation candidates)

| Pattern | Copies |
|---|---|
| `getStatus(row)` tone mapping | 8 (leave, attendance, expense, DN, MR, WO, JC, QC) |
| `resource/… + get_count` list loader | 12 |
| `docRef` + effect sync | 9 |
| "Save/transitions/Submit/Back/Cancel/Delete" header array | 3 near-identical + 1 divergent |
| Weekly-off/holiday day-set extraction | 2 |

### 9.12 Store: invalid Material Request types (fixed 2026-10-13, pages pending)

**The Store MR hub could never have worked for two of its five tiles.**
`Store/material-request/index.jsx:17-48` mapped tiles to:

| Tile | Value sent | Verdict |
|---|---|---|
| Purchase Request | `"Purchase"` | ✅ valid |
| Material Transfer | `"Transfer"` | ❌ **HTTP 417** — option is `Material Transfer` |
| Material Issue | `"Material Issue"` | ✅ valid |
| Material Receipt | `"Material Receipt"` | ❌ **HTTP 417** — not an MR type at all; it is a *Stock Entry purpose* |
| Customer Provided | `"Customer Provided"` | ✅ valid |

ERPNext's own `validate_material_request_type` (`material_request.py:236-240`)
checks nothing; the rejection comes from Frappe's `_validate_selects`
(`base_document.py:892-920`) as a generic 417 with no field name. A user would
have seen an opaque error with no idea which field was wrong.

**Status: FIXED 2026-10-13.** The Material Request pages were rewritten
(purpose-keyed routes, no type dropdown at all). The type now comes only from
`config/storePurposes.js`, reached via the `:purpose` route segment, and is
guarded by 26 smoke assertions. The `/store/material-request/type/:type/*` routes
are gone, so a stale link carrying an invalid value can no longer reach the form.

The removal is deliberate rather than a validation: there is **no Purpose
dropdown** any more. A purpose is chosen by the card you clicked on the way in,
so there is no control that could produce an invalid value in the first place.

### 9.13 Data prerequisite: BOMs are not tagged with a Project

Project-scoped indents resolve items via `BOM.project`. On the dev database
inspected 2026-10-13 (`devoltrans/db_backup-dev.sql`): **1 BOM, 0 tagged**, 1
Work Order with no project, 9 Material Requests **all of type `Purchase`** and
none carrying a `project` on any of their 23 items. Both Stock Entries are
unlinked (`material_request` / `material_request_item` empty).

### 9.14 i18n: a tile title that rendered an i18next error (fixed 2026-10-13)

`store.tiles.*` are nested `{title, description}` **objects**. The Store hub
passed `titleKey: "store.tiles.stockEntry"` without `.title`, so i18next returned
the object and React rendered its warning **as the tile's title**:

```
key 'store.tiles.stockEntry (en)' returned an object instead of string.
```

Six tiles were affected (Stock Entry, Stock Balance, Item Master, Warehouse,
Bill of Materials, Delivery / Dispatch). Their *descriptions* rendered fine,
because those keys did carry `.description` — which is exactly why it survived
review and why the Store dashboard looked half-translated.

**Why every static check missed it:** the key exists in the dictionary. A
key-presence audit, a three-language parity check, and a search for unresolved
keys all pass. Only *resolving the key and rendering it* reveals that the
resolved value is an object rather than a string.

That is what `.smoke-tmp/storecheck.jsx` now does: it renders the Store
dashboard, the all-requests list and the Give Items queue, strips the markup, and
fails on either a dotted-key token or i18next's `returned an object instead of
string` text.

The same trap exists anywhere a label is indirected through a config object —
`ActionTile`'s `titleKey`/`descriptionKey` are the only such indirection today.

---

## 10. Verification

Three framework-free suites, all runnable from `erpnext_ui/frontend/`:

```bash
# business-logic assertions over lib/ and config/
SSR_ENTRY=.smoke-tmp/rules.jsx SSR_OUT=.smoke-tmp/out-rules \
  npx vite build --config .smoke-tmp/vite.config.mjs && node .smoke-tmp/out-rules/entry.mjs

# SSR render of the request forms + GenericForm + DocStatusField
npx vite build --config .smoke-tmp/vite.config.mjs && node .smoke-tmp/out/entry.mjs

# SSR render of Store + Employee Self Service surfaces AND the Purchase Receipt
# picker/dialog (needs SSR_MODAL_STUB=1 -- see AGENTS.md; Radix portals
# AppModal so its content is "" under renderToString), asserting no
# translation key leaks
SSR_ENTRY=.smoke-tmp/storecheck.jsx SSR_OUT=.smoke-tmp/out-store \
  npx vite build --config .smoke-tmp/vite.config.mjs && node .smoke-tmp/out-store/entry.mjs
```

Plus `npm run lint`, `npm run build`, and `ruff check erpnext_ui/api.py`.

Running them dirties the committed `.smoke-tmp/out*/entry.mjs` artifacts —
`git checkout -- erpnext_ui/frontend/.smoke-tmp/` afterwards.

### 10.1 Last run — 2026-10-13, after the Stock Entry rework

| Check | Result |
|---|---|
| rules suite | **234 passed, 0 failed** |
| request-form render | **all forms render** |
| store + ESS + receipt dialogs + balance + return | **108 passed, 0 failed** |
| `npx eslint src` | **clean, 0 problems** |
| `npm run build` | **✓ built** |
| `ruff check erpnext_ui/api.py` | 1 error — `F841` at `:416`, **pre-existing** (reproduced against `HEAD`) |
| route audit | 1 dead link — `/quality-templates`, **pre-existing** (§9.8 item 3); **0 orphan `/store` routes** |

Two groups of assertions in that suite are new. It renders `StockEntryPage` and
checks the posting date and time inputs actually carry **today** and **now** —
both used to render blank, which is not cosmetic (§11.3). It also renders the
merged ESS dashboard and asserts all nine tile names appear, because the leak
regex previously did not cover the `ess` or `requests` namespaces at all.

### 10.2 Last run — 2026-10-21, after the Parameter Group work

| Check | Result |
|---|---|
| rules suite | **563 passed, 7 failed** — the 7 are **pre-existing** (see below); the 33 new Parameter Group assertions all pass |
| request-form render | **all forms render** |
| store + ESS + receipt dialogs + balance + return | **125 passed, 1 failed** — the 1 is **pre-existing** |
| `npm run lint` | **15 errors** — **pre-existing**, unchanged from `HEAD` (`.smoke-tmp/*` and `src/pages/ESS/requests/expense/ExpenseClaimForm.jsx`); the new files are clean |
| `npm run build` | **✓ built**, `erpnext_ui/public/erp_ui/` regenerated |

**The suites do NOT currently pass, and did not before this work either.**
Verified against a clean tree at `HEAD` (`318f506`): the rules suite reports
`530 passed, 7 failed` and the store suite `125 passed, 1 failed` — the same
8 failures. They come from the Purchase Receipt rework ("Improve purchase
receipt item selection"): six rules assertions about the receipt picker and
the attach surfaces, one about `src/lib/docTransition.js` reading `loaded.docs`
off a raw `get("method/")` response, and one store assertion, *"ess: leave and
expense attach actions are draft-only"*. **§10.1's "0 failed" is from
2026-10-13 and is stale.** The `ok(...)` helper prints `FAIL: <name> got:
<detail>`, so the names above are what a run prints.

### 10.3 Last run — 2026-12-12, after the correctness campaign

| Check | Result |
|---|---|
| rules suite | **670 passed, 0 failed** — exits `0` |
| request-form render | **all forms render** |
| store + ESS + receipt dialogs + balance + return | **140 passed, 0 failed** — exits `0` |
| `npm run lint` | **19 problems** (18 errors, 1 warning) — **pre-existing**, 16 in `.smoke-tmp/`, 3 in `src/` |
| `npm run build` | ✓ built, `erpnext_ui/public/erp_ui/` regenerated |

**Both suites are green for the first time since 2026-10-13**, and the
interim failures named in §10.2 are all closed — see `docs/UI_DESIGN_REVIEW.md`
§5, which records each one and whether the **gate** or the **source** was
wrong. The answer for every group was the gate except for one docstring
(`_attachment_types` in `ui_documents.py`) and the original i18n work in
`b00837b`. **No application logic changed** to make a suite pass.

Two of the three store failures were anchor rot: *"banner does not claim rate
is locked"* sliced rendered text at `"Basic Information"`, a section that only
renders when there is **no** purchase order, so on a PO receipt it tested the
whole page and matched the items table's `Rate` column; *"whole-number note
sits on the quantity field"* anchored on `indexOf("Rejected")` for a field that
no longer exists (it returned `-1`, so a correctly placed note failed `135 <
-1`). The third, *"attach actions are draft-only"*, was a real contract change:
the button now survives submit so files stay previewable, and the **write** is
gated by `readOnly={isSubmitted}` on the dialog instead.

Because both suites are green, the gate is no longer *"no new failures against
a measured baseline"* — **any failure is a regression.**

## 11. Stock Entry rework (2026-10-13)

### 11.1 The three things that were actually broken

1. **`posting_date` / `posting_time` started empty.** The form is for recording a
   movement that is happening now, and the storekeeper had to remember to set
   both. Now seeded from `utils/localDateTime.js`, which formats in **local**
   time. The old code would have been wrong even once seeded: `toISOString()`
   returns UTC, so a store in any positive-offset timezone would silently post
   yesterday's movements for eight hours a day.
2. **"Get Items" opened a raw ERPNext-doctype dropdown** (`Material Request`,
   `Work Order`, `Item`, …). It asked the user to know ERPNext's internal model —
   the exact thing the Store hub exists to hide.
3. **Submit was never gated.** `canSubmit` existed on the hook and nothing read
   it, so Submit opened a confirmation dialog on an empty entry.

### 11.2 `GetItemsModal` — sources per purpose

`SOURCES` maps each purpose key to the sources that can actually feed it, and
nothing else is offered:

| Purpose | Sources |
|---|---|
| `issue`, `transfer` | pending indent, own item |
| `receipt` | own item |
| `transferForManufacture`, `consumption` | work order, own item |
| `manufacture`, `repack`, `disassemble`, `subcontractor` | own item |

Documents are opened through ERPNext's own mappers, never hand-rolled:
`material_request.make_stock_entry` and
`erpnext.manufacturing...work_order.make_stock_entry`. That is invariant **§17**
— the mappers set the linkage fields, and rebuild that mapping by hand is how
linkage gets forgotten, which silently stops the source document's progress from
updating.

Note the modal is keyed on `show` + selected type, so it remounts per purpose.
That is deliberate: a `useEffect` reset would `setState` synchronously and
cascade a render, which this repo's `react-hooks/set-state-in-effect` rule
correctly forbids. Remounting gets the same fresh state with no extra render.

### 11.3 Why the defaults are asserted, not just implemented

`posting_date` in the future throws `ERPNextValidationError` on save. An empty
date is therefore not a cosmetic gap — it defers a guaranteed server error to
the one moment the user is trying to complete real work. Hence the two new
assertions in `storecheck.jsx`.

### 11.4 Still open on this screen

- `StockEntryTypeSelector` still lists raw ERPNext types. Grouping the nine into
  the `STOCK_ENTRY_PURPOSES` buckets from `config/storePurposes.js` is the
  remaining piece of this work.
- `useStockEntry.js` still imports `STOCK_ENTRY_PURPOSES`; confirm the mapping is
  used where the raw type is validated.

## 12. Requests + ESS merge (2026-10-13)

### 12.1 What was wrong

Employee-facing HR work was split across **two** hubs for the **same** people:

| | Dashboard tile | Sidebar group | Module key | Routes |
|---|---|---|---|---|
| Requests | `{key:"requests", route:"/requests", moduleKey:"ESS"}` | "Requests" | `ESS` | `/requests/{leave,attendance,expense}` |
| Employee Self Service | `{key:"ess", route:"/ess", moduleKey:"ESS"}` | "Employee Self Service" | `ESS` | `/ess/*` |

Both entries carried the **same `moduleKey: "ESS"`**, so access control could not
tell them apart — hiding one never hid the other, and both rendered for exactly
the same users. Worse, the ESS dashboard already linked to `/requests/leave`,
`/requests/expense` and `/requests/attendance`, so a user who picked "Employee
Self Service → My Leave" landed on a page whose breadcrumb said **Requests**.
Three of the nine ESS tiles pointed across the boundary.

The i18n namespaces were already coupled: `ess.json` owned **both** the `ess`
and `requests` namespaces, so the "two modules" were one file all along.

### 12.2 What changed

- `pages/requests/**` moved to `pages/ESS/requests/**` via `git mv`; the old
  `pages/requests/index.jsx` hub is deleted.
- One canonical path space under `/ess`, singular and hyphenated:
  `/ess/leave`, `/ess/attendance-request`, `/ess/expense-claim`. Note
  `attendance-request` is not `attendance` — `/ess/attendance` is the
  read-only calendar.
- `/requests/*` survives as ten `<Navigate replace>` redirects. Redirect rather
  than a duplicate route on purpose: HashRouter makes every URL typeable
  (§6), these paths are already in shared links, and one canonical path means a
  stale link cannot render a page whose own breadcrumbs disagree.
- `/ess/Salary Slip` and `/ess/ToDo` became `/ess/salary-slip` and
  `/ess/todo`. The first had a **literal space** in the URL. `GenericList`
  resolves its doctype from `useParams()`, so a slug would have queried a
  doctype named `salary-slip`; `doctypeOverride` supplies the real name.
- Dashboard lost its duplicate tile; the sidebar's two groups became one.
- Tile copy is named for the **task**, not the doctype: "Apply for Leave", not
  "Leave Application". This also fixed a typo — `attendanceRequests.title` read
  **"Attendance Required"**.

### 12.3 Why the sidebar merge needed the dashboard merge

They are the same list. Leaving the sidebar with two groups and the dashboard
with one tile would have made the sidebar strictly worse than the grid it links
to, and would have re-created the split the moment someone added a module.

### 12.4 Invariants touched

- **§6 (HashRouter).** Every moved path keeps working via redirect. Nothing new
  is gated only by hiding a nav item — the redirects carry no permission logic
  of their own, they land on routes that already had exactly the access the old
  ones had.
- **§16 (`titleKey` must resolve to a string).** `ess.tiles.*` are
  `{title, description}` objects, so the merged dashboard's `titleKey` needs
  `.title`. `storecheck.jsx` now asserts all nine names render, and its leak
  regex covers the `ess` and `requests` namespaces, which it previously did not.

## 13. Purchase Receipt: picker + measured weight (2026-10-13)

### 13.1 What was wrong

A PO with 28 lines rendered as a full-height stack of cards. Receiving three
items meant reading all of them, and every row looked equally actionable
whether or not it had already been received. Separately, the conversion factor
came from ERPNext's `get_conversion_factor`, i.e. **item master** — correct for
a fixed UOM relationship, wrong for a weighed delivery, where the factor is a
measurement that changes every time.

### 13.2 The mechanic

Outstanding lines live in an `available` catalogue; only picked lines reach
`doc.items`. The catalogue is whatever `make_purchase_receipt` returns — its map
condition (`purchase_order.py:782-786`) already excludes fully-received and
`delivered_by_supplier` lines, so "outstanding" is ERPNext's answer and nothing
here re-derives a quantity.

The dialog asks for **numbers only**, never ERPNext mechanics:

```
received_uom == stock_uom  ->  ask quantity                    -> factor = 1
received_uom != stock_uom  ->  ask qty in received_uom
                                ask total in stock_uom         -> factor = total / qty
                                (required, not optional)
```

### 13.3 The four rules that make a factor other than 1 legal

| Rule | Source |
|---|---|
| `uom` compared to the PO line -> received UOM pinned on PO rows | `purchase_receipt.py:315` |
| `conversion_factor` not in `compare_fields` -> never compared | `transaction_base.py:125-127` |
| `uom == stock_uom` -> factor force-reset to 1.0 | `stock_controller.py:110-116` |
| client-supplied non-zero factor respected; excluded from rounding | `buying_controller.py:362`, `:361` |

Plus a fifth that gates the field: `validate_uom_is_integer("stock_uom",
"stock_qty")` (`purchase_receipt.py:278`) — the **stock** qty against the
**stock** UOM's whole-number flag. The previous code checked the transaction qty
against the transaction UOM, which is a different pair and is not what the
server enforces.

A sixth, found in the live settings: with `Buying Settings.maintain_same_rate`
on and action `Stop` (QA has both, and no override role), a rate differing from
the PO by >=0.01 **throws** (`transaction_base.py:165-172`). The old editable
rate field was therefore a guaranteed save failure. It now follows the setting
at runtime and fails closed to read-only.

### 13.4 Two bugs the new tests caught

- `computeFactor(10, "")` returned **0**, not `null` — `Number("")` is 0 and
  passes an `isFinite` check, which would have booked `stock_qty` 0 and looked
  like a successful save. The guard is now on the raw value.
- The PO banner claimed rate was locked, which stopped being true once rate
  became conditional. Found by dumping the rendered text, not by the suites.

### 13.5 `_rid`

`uomInfo` is keyed by a stable per-row `_rid`, not by row index. The tray can be
reordered and the picker appends/removes, so an index-keyed cache attaches one
item's unit data to another the moment anything moves — surfacing as a wrong
whole-number error or a stale total on whichever row lands on that index.

### 13.6 Two bugs live verification found (static checks had missed both)

Neither was reachable from the unit suites; both appeared only once the backend
was actually deployed and called.

**1. `frappe.db.sql` does not take named parameters.** In
`_requested_qty_by_project_item` the query used psycopg2-style placeholders:

```python
where project = %s and parent in %(parents)s
{"project": project, "parents": tuple(parent_names)}
```

`frappe.db.sql` passes values straight to pymysql, which has no named-parameter
support, so the **dict was str()-ed into the statement**:

> `You have an error in your SQL syntax ... near ''project': "'W-0268'", 'parents': "(...)'"`

`get_project_items` was 100% broken. The fix is positional — which is also
ERPNext's own convention for an IN list (`general_ledger.py:745-750`):

```python
where project = %s and parent in %s
(project, tuple(parent_names))
```

Worth remembering: **Frappe is not Django.** `%(name)s` is a psycopg habit that
silently type-checks fine in Python and only explodes at the database.

**2. A measured total could book the wrong stock on a whole-number item.**
`needsMeasuredTotal` originally asked only "does the received UOM differ from
the stock UOM?". On the live `W-0268-01-001` (stock_uom `Nos`, also `Kg`) that
meant picking `Kg` offered a **"Total received (Nos)"** field, and entering
10 Kg against a total of 25 gives factor 2.5 -- so ERPNext books **25 Nos of
stock from a 10 Kg delivery**. It saves cleanly; the quantity is silently wrong.

A weight cannot be stock when the stock UOM counts whole pieces, so there is no
coherent meaning for the field there. `needsMeasuredTotal` now additionally
requires the **stock UOM** not to be `must_be_whole_number`. Note this is the
mirror of the user's own rule ("show weight only where stock is weighed").

`validateLineRow` still checks `stock_qty` against the stock UOM's flag
*independently* of whether the field was rendered -- that rule is what ERPNext
enforces, so it must not depend on a UI decision to be checked at all.

### 13.7 Live data as of 2026-10-13

- 631 items. `stock_uom`: Nos 480, Kg 89, Set 38, Roll 13, Meter 1.
- `must_be_whole_number=1`: Box, Nos, Pair, Set, Unit. `Kg` is not.
- **No Kg-stocked item has a second UOM**, and the only multi-UOM items are the
  `W-0268-*` Nos-stocked ones. So there is currently **no item on the site the
  weighed path can be exercised against** -- it needs an item stocked in `Kg`
  that also carries a counting UOM, plus a PO raised in that counting UOM.
- `W-0268-01-001` has `Kg` at conversion factor **1.0** ("1 Kg = 1 Nos"),
  which is placeholder data.

### 13.8 Verified against live QA (2026-10-13, after deploy)

- All four endpoints answer. `get_project_items` returns the project BOM with
  28 items (so the earlier "no BOM is tagged to a project" note is stale -- a
  `BOM-FG-W0268-PT-001` now carries `project = W-0268`).
- `make_purchase_receipt` on `PUR-ORD-2026-00010` returns exactly the 28
  outstanding lines, every one carrying a distinct `purchase_order_item` and no
  duplicates -- which is what the picker keys on.
- Ran the **real client module** over all 28 live lines: 0 would offer a
  measured total, 0 would fail client validation, and `needsMeasuredTotal(info,
  "Kg")` is false for `W-0268-01-001` -- the Nos trap from §13.6 is closed.
- Rendered the real picker and dialog against that data. The weighed row shows
  `Total received (Kg)` / `= 2.54 Kg each` / `Stock quantity (Kg) 25.4 Kg`
  and no conversion-factor input.
- A copy bug surfaced only from rendered text: the whole-number note sat under
  "Rejected Qty" and read as though it belonged to that field. It now renders
  as the quantity field's own hint.

### 13.9 Still open

- The four endpoints added this session (`get_item_uom_options`,
  `get_indent_queue`, `get_project_items`, `get_indent_list`) were **not on QA**
  as of this writing. `get_item_uom_options` failing is why the UOM field
  appeared missing rather than erroring; the other three mean the Give Items
  queue, the All-requests list and project item lookup are silently broken
  there too.
- `StockEntryTypeSelector` still lists raw ERPNext types.
- No batch/serial UI: with `batch_number_series` on the item ERPNext names every
  batch itself, so there is genuinely nothing to ask. Note this ERPNext version
  spells it `batch_number_series` + `create_new_batch` + `has_batch_no` — not
  `batch_no_series`.

## 14. Stock Balance with traceability (2026-10-13)

### 14.1 What was wrong

The page queried `Bin` for four fields and rendered item code, warehouse, a
quantity badge and a value. `Bin` is a current snapshot per item+warehouse, so
it can answer "how much" and nothing else -- not where stock came from, what it
cost, or what has happened to it.

The live demonstration is item `CORE`: 3 Kg, all from **PR-26-00008**, at
**2 Kg @ 1000 and 1 Kg @ 1200**. The old view rendered that as
"3 Kg @ 1066.67" and hid the only interesting fact about the stock -- that it
is two lots bought at two prices.

### 14.2 The shape

    opening -> in -> out -> closing, with value, reserved and free stock

and, per row, the Stock Ledger that produced it.

**The opening is solved for, not scanned.** The closing position is read
directly -- from `Bin` when the period ends today, which needs no scan at all --
and then `opening = closing - in + out`. Computing it independently would mean
reading every ledger row ever written before the window.

### 14.3 Two limits built in rather than hidden

**Value is only exact for today.** `Bin.valuation_rate` is today's moving
average. For a period ending in the past the quantity columns are exact but the
value would describe a different moment, so `isValuationAccurate` blanks those
cells and the page says "value as of today". A confident wrong number is worse
than a blank.

**The opening scan is unbounded in principle.** ERPNext's own report has the
same shape (`stock_balance.py:449-452`). Mitigated by a current-month default,
a row cap, and a warning when no item/warehouse filter is set -- not eliminated.

### 14.4 Presentational split, and why it was forced

`renderToString` is synchronous, so a component that fetches on mount always
renders its loading state under SSR and its content can never be asserted. The
first store-suite run failed 10 assertions for exactly this reason. So
`BalanceTable` and `TrailTable` are exported separately from their fetching
wrappers. That is not test-driven contortion -- it is also the reason "both
rates appear, not one blend" can be asserted at all.

### 14.5 Two bugs caught before deployment

Neither was reachable from the unit suites, and both would have thrown on the
first live call.

**`_where` would have crashed.** It did `clauses = list(extra)` where `extra` is
a list of `(clause, value)` *tuples*, so `" and ".join(clauses)` raised
`TypeError: expected str instance, tuple found` on every call that passed a date
bound -- i.e. every call. It also collected only the filter values, forcing
each caller to prepend its date bounds by hand, which is how a bound ended up
duplicated in the values while the SQL still had one `%s` for it. Now clause
text and values are appended together in one place, and callers just use the
params handed back.

**A past-period row read fields that query does not select.** The historical
closing query selects `item_code, warehouse, actual_qty`, but the merge read
`bal.stock_uom` and `bal.reserved_qty` unguarded. A `_dict` raises
`AttributeError` for a key it does not have, so **every historical To Date
would have 500'd**. Both are now `.get()`.

Found by simulating the generated SQL and comparing `%s` counts against the
values passed -- a check worth repeating for any new raw SQL in this file.

## 15. The endpoint that was not whitelisted (2026-10-13)

### 15.1 What happened

All three stock-balance endpoints shipped without `@frappe.whitelist`, so every
call from the SPA died with:

    Function erpnext_ui.api.get_stock_balance_summary is not whitelisted.

Reported live by the user, not caught by anything I ran.

### 15.2 Why nothing caught it

- Both smoke suites **stub `fetch` to throw**, so they never call an endpoint.
- The rules suite only exercises pure `lib/` modules.
- ESLint and ruff have no concept of a Frappe decorator.
- I simulated the generated SQL by hand, which proved the queries were
  well-formed but never proved they were *reachable*.

All suites green and the feature completely unreachable. I described that as
"verified"; the suites were genuinely green and it did not mean the endpoint
worked. That was overclaiming.

### 15.3 The guard

A rules-suite assertion parses `erpnext_ui/api.py` and fails if any `def get_*`
lacks `@frappe.whitelist`. Scoped to `get_*` deliberately: `has_app_permission`
and `boot_session` are public, have no decorator, and are called by a boot hook
rather than by the SPA -- flagging them would have made the check unusable.

Verified by removing one decorator and confirming the suite fails with exit 1,
then restoring it and confirming exit 0. It resolves `api.py` by walking up
candidate depths rather than hardcoding one, because `import.meta.url` points at
the *built* entry, so a fixed depth silently stops parsing the day `SSR_OUT`
changes.

### 15.4 Two more bugs found while diagnosing

**`frappe.qb.new_query` does not exist.** Used in `get_bundle_trace`; searching
all of frappe and ERPNext finds **zero** usages. The real constructor is
`frappe.qb.from_(table)` (see
`buying/report/supplier_quotation_comparison.py:39-42`). So that endpoint was
broken twice over. `.isin()` itself is fine -- ERPNext uses it widely.

**`frappe.utils.get_first_day(dt)` returns a `date` object** unless called with
`as_str=True` (`data.py:395-410`). The original code round-tripped it through
`format_date(...)`, which did work, but `as_str=True` is the intended call.

### 15.5 The process gap this exposed

I cannot verify from here that a Frappe endpoint is *reachable* -- only that its
SQL and its pure logic are sound. Until this guard existed, every new endpoint
carried that risk silently. Worth asking whether the next endpoint should be
smoke-called against QA immediately after deploy rather than waiting to be
reported.

## 16. Return remaining material to stock (2026-10-13)

### 16.1 The action

A per-row **Return this material to stock** button on the Stock Balance report.
One Stock Entry, purpose **Material Transfer**, from where the material is now
(Work In Progress) to Stores. Deliberately one purpose: the ask was a single
thing a shopfloor user can finish without learning ERPNext.

The button lives on the balance row rather than its own screen because the
context it needs -- which item, which warehouse, how much -- is already in view.

### 16.2 Item creation is part of it, and atomic

The user can either return under the existing code or create a **new Item** for
leftover that is a different specification. Both paths plus the movement are ONE
whitelisted call, not three document creates:

- a half-done pair leaves a junk Item in the master with no movement against it
- the SPA does not know what its user's role holds, so the permission check
  belongs server-side (CREATE on `Stock Entry`, and on `Item` only when creating)

Only `item_code`, `item_group` and `stock_uom` are mandatory (`item.json`);
`Item.validate()` fills `item_name`, `description` and the stock-UOM conversion
row itself (`item.py:184-215`). `item_code` is the autoname
(`autoname: field:item_code`), so a collision is an overwrite risk -- hence the
explicit `frappe.db.exists` check.

### 16.3 Batch and serial: ERPNext's rule, surfaced honestly

`get_return_stock_entry_context` reports what the item needs so the dialog asks
only that. The rule, from `serial_batch_bundle.py:190-195` and `:294-308`:

| Item setup | Dialog behaviour |
|---|---|
| batch + `create_new_batch` + `batch_number_series` | asks nothing, says it will be generated |
| batch + `create_new_batch`, **no** series | **must ask** -- ERPNext has nothing to generate from and throws at save |
| batch, no `create_new_batch` | must ask (existing batch) |
| serial + `serial_no_series` | asks nothing |
| serial, no series | must ask, one number per line |

A newly created item never has a series, so if it is tracked the number must be
typed -- the dialog does not offer auto-naming for it.

The bundle itself is built server-side by
`make_bundle_using_old_serial_batch_fields` from `batch_no` / `serial_no` on the
row (`stock_controller.py:252-288`), which sets `use_serial_batch_fields` itself.
That is the supported path: the SPA cannot call `make_serial_batch_bundle`
because it is a Python helper, not a whitelisted method. ERPNext's own working
payload is `test_stock_entry.py:711-750` -- one bundle per row, anchored to
`t_warehouse`.

**Expired batches are not a risk here.** `validate_serialized_batch` skips the
expiry check for Material Transfer (`stock_controller.py:206`, `:225-226`), so
leftover from a job comes back regardless of batch age.

### 16.4 Test scope, stated honestly

The batch/serial decision logic lives in `api.py`, which the JS suites cannot
import -- there is no Python harness in this repo. So the rules suite
**restates the documented rule** rather than executing the server's, and a
comment in `rules.jsx` says so. What *is* executed is a contract check: every
context key the dialog reads must be one the server returns, which catches a
rename or a response typo. That is the realistic failure, and it is the same
class as invariant 16.

`ReturnToStock` takes an optional `context` prop purely as an injection seam.
Under `renderToString` a component that fetches on mount can only ever render
its initial state, so without it the batch/serial rules are untestable.

### 16.5 Two bugs the assertions caught

- The contract check failed on three keys (`auto_serial`, `has_batch_no`,
  `has_serial_no`). Two were my list being wrong; `auto_serial` was a genuine
  gap -- a serial item with a series asked nothing and said nothing, so the
  dialog now explains that. The list was trimmed to the four keys actually read.
- The auto-batch/auto-serial notes read `ctx` directly while the fields read
  `effective`. With `context` injected, `ctx` is null and the notes silently
  vanished. Both now read the merged view.

## 17. Stock Balance UX: trail placement and inline filters (2026-10-13)

### 17.1 The trail rendered under the wrong row

Expanding a row mounted the ledger **after the closing `</tbody>`**, so opening
row 3 of 20 dropped the history below row 20 -- the user had to scroll past
every other line to see what they had just clicked, and the connection between
the row and its history was lost entirely.

It is now a `<tr>` inside the tbody, directly after its own row, spanning every
column. The column count lives in one `COLUMN_COUNT` constant, because a
mismatch does not error -- it silently squeezes the trail into column one. Both
counts are asserted against the rendered HTML: header `<th>` count, data-row
`<td>` count, and the `colSpan` all have to agree.

### 17.1a The desktop row was three flex children fighting

The first inline version laid the row out badly, and no source-level check
caught it. Three children all claimed the row at once:

- the search box was `sm:w-1/2` -- a hard half of the toolbar
- the filter row was `flex-1`
- the action cluster was **also** `flex-1`

So the filters received what was left after search took half and actions took
half of the remainder: roughly a quarter of the toolbar, for the thing the
inline row exists to give space to.

The row is now a single flex line with one clear job per part: search takes a
fixed `w-56 shrink-0` slot when inline, the result pill never grows, the
filter row is `flex-1 min-w-0` and wraps internally, and the actions are
content-width pushed right with `ml-auto`.

### 17.1b A regression the source greps could not see

Giving the action cluster `shrink-0` unconditionally passed every assertion I
wrote against the source -- and broke **every other list in the app**, because
without the inline row its `flex-1` is what pinned it to the far right. With
`shrink-0` the actions sat beside the result count instead.

It was only visible by rendering the toolbar and reading the classes off the
DOM. The compact path now keeps `flex-1`; only the inline path uses `ml-auto`,
and both are asserted from the rendered markup rather than from source. That is
the same lesson as the whitelist bug in the opposite direction: source checks
catch renames, rendering catches layout.

### 17.2 Filters inline, dropdown when short

`ActionBar` gained an opt-in `inlineFilters`. When the toolbar is wide enough
the filters render as a wrapping row beside the search box; when it is not,
they fall back to the existing dropdown. Stock Balance opts in because five
filters behind one button is a click per use.

**The width test is a measurement, not a breakpoint.** A media query knows the
viewport; the toolbar is only part of it, and the filter count varies per report,
so "5 filters" and "3 filters" should collapse at different widths. New hook
`hooks/useElementWidth.js` uses a `ResizeObserver` against the container.

The required width is an *estimate* (search + count pill + per-filter slot +
action cluster), deliberately not measured from the fields themselves --
measuring them means rendering them first, which is the thing being decided.
Measured width starts at 0 so the first paint shows the compact control rather
than flashing a filter row that then wraps.

`FilterFields` gained an `inline` mode because it renders
`grid grid-cols-1`; appending a flex `className` fights that rather than
replacing it. The Sheet and popover callers do not pass `inline`, so every other
list is byte-for-byte unchanged.

### 17.3 A bug the suites caught immediately

`showInline` was first declared **above** `ownsFilter`, which it reads. Every
ActionBar consumer -- i.e. every list in the app -- threw
`Cannot access 'ownsFilter' before initialization`. The store suite renders
ActionBar through the Stock Balance page and failed on the spot.

This is the same shape as the whitelist bug in a different place: a change to a
**shared** component, where one consumer's test is enough to catch it because
that consumer is exercised. Worth noting the contrast -- the whitelist gap
survived because nothing called the endpoint, while this one did not.

## 18. NL-specific Purchase Receipt workflow (2026-10-15)

The Store Purchase Receipt queue starts with a supplier, then lists that
supplier's submitted POs with outstanding quantities. ERPNext's
`make_purchase_receipt` mapper still supplies the selected PO's supplier,
currency, warehouse, taxes and outstanding item rows.

Optional item-specific receipt features use the `erpnext_ui` hook contract:
`purchase_receipt_capabilities` contributes a dict from a dotted provider path,
and `purchase_receipt_item_capabilities` contributes per-item data. The
`erpnext_ui.api.get_purchase_receipt_capabilities` and
`get_purchase_receipt_item_capabilities` endpoints return merged results.
Missing providers mean an ordinary ERPNext receipt; the UI must not call a
customer app by name. Each provider is responsible for its own feature flag and
eligibility rules. The NL plate app contributes its existing weight settings
and weighed-item classifier through these hooks.

Weighed receipt rows capture supplier weight and optional weighbridge weight.
A newly added plate row pre-fills BOTH measurement fields with its estimated
weight, and both stay editable. The estimate is received quantity × theoretical
unit weight, never the PO's copied `custom_est_weight_kg` on a partial receipt:
that field is for the ordered quantity. An existing stored measurement is never
overwritten, because the helper is not run from `loadPlateStatus` or the save
preflight.
When a truck net weight is entered, the UI allocates it proportionally across
only the eligible weighed lines using their estimated weights, rounds each line
to three decimals and puts the rounding remainder on the last line. It stores
those allocations as weighbridge measurements, never as supplier weights. The
backend checks the allocation sum and resolves accepted/billable weights. The
approver-only decision remains governed by the app's setting and server role
check. A PO-derived per-kg rate is displayed as sourced and locked; a non-PO
receipt can enter or edit it. Drafts can be saved with incomplete weight data.

Heat Number and MTC belong to Quality Inspection, not Purchase Receipt. For
the NL weight feature, a submitted inspection of a weighed item requires a Heat
Number. A submitted QI stamps its batch or serial; Purchase Receipt submission
also applies already-submitted QI metadata, covering either inspection timing.
Existing PR Item values are copied to inventory records by an idempotent
migration before those Custom Fields are deleted.

The plate detail summary should expose the full receipt calculation: theoretical
weight per plate, estimated total weight, variance, accepted weight, accepted
weight per plate, standard per-plate `rate` in INR, and line `amount` in INR.
The latter two are previews derived from accepted weight × rate per kg when a
weight has been accepted. `custom_unit_weight_kg`, supplier/weighbridge weights,
`custom_rate_per_kg` remain the stored or editable inputs as appropriate. Heat
and MTC are entered on QI. The regular editable rate input stays hidden for plate lines; show
the ERPNext rate as a read-only derived value.

Both draft Save and Submit must refresh plate classification for every current
receipt row before validating. The UI's `plateLookupFailed` message is shown
when classification is unknown (`null`), and Submit previously retried the API
while Save only read cached state. A quick draft save could therefore be
blocked without making a request. Keep the save and submit preflight behavior
aligned, and pass the returned status map directly to validation rather than
waiting for React state updates.

Keep `ReceiptLineForm` shared by the workbench and edit dialog so computed
weight, validation, and NL fields behave the same in both. Existing ERPNext
child fields and PO mapper fields must survive loading and saving; strip only
UI-only helper keys from payloads. The receipt landing page lists recent drafts
so users can resume them.

The feature is restricted to the Store UI and is driven by optional provider
settings and per-item eligibility. Do not treat frontend visibility as backend
enforcement. A different app can implement the same hook contract without
changing the UI. The capability response includes `can_decide_weight`; if role
behavior changes, update the provider and UI contract together.

The frontend production build writes hashed files and a manifest into
`erpnext_ui/public/erp_ui/`; rebuild after source changes. Targeted ESLint and
build succeeded for this receipt implementation. At that time full lint still
reported existing issues in `.smoke-tmp/rules.jsx`, `.smoke-tmp/storecheck.jsx`,
`.smoke-tmp/domShim.js`, `.smoke-tmp/entry.jsx`, and
`src/pages/ESS/requests/expense/ExpenseClaimForm.jsx`; avoid changing those
unless the task is to fix their lint errors.


## Per-UOM validation and offcut snapshots (2026-11-02)

Enabled items fail validation on broken/missing Formula inputs or a missing
Direct Entry measurement. Document quantity never substitutes for another UOM.
Blank Formula measurements use the calculated baseline; Frappe normalizes blank
Float fields to zero, so stored zero `custom_chargeable_qty` means no override.
The dedicated rate must be positive. Disabled items remain untouched; a zero
plus/minus tolerance leaves that side unrestricted. Supplier Quotation has the
same server-side override as other buying documents. Tax/total failures surface.

`add_uom_pricing_snapshot` persists effective UOM, formula/parameters and measured
quantity on transaction rows. `addsol_nl_custom` stamps per-piece snapshots and
allocates the source serial's current inventory valuation to offcuts. Migrate
ERP UI first, then the custom app. Legacy fields and historical Kg records stay.
Local pricing tests: `python3 -m unittest discover -s tests -v`.


## Estimated versus actual pricing quantity (2026-11-02)

`custom_estimated_chargeable_qty` and `custom_estimated_pricing_amount` are
read-only display fields on all ten pricing item tables. `_apply_uom_pricing`
writes them from the formula baseline, separately from the operator's actual
`custom_chargeable_qty`; the baseline also travels in the frozen snapshot.
`get_uom_pricing_estimate` requires Item read permission and computes the baseline
without a rate or a measured override. Direct Entry returns no formula estimate.

Desk no longer seeds an estimate into the actual quantity field. Its handlers
refresh the separate fields on Item/quantity/rate edits and discard stale replies.
`UomPricingEstimate` supplies the same display to generic buying/selling item
rows and the bespoke MR, Delivery Note and Purchase Receipt screens. Submitted
rows use the saved baseline instead of today's Item rule. The migration backfills
only from existing frozen snapshots, without touching booked amounts.

Checks: `python3 -m unittest discover -s tests -v`,
`node tests/test_uom_pricing_desk.mjs`, targeted frontend lint, `npm run build`.
Deploy requires `bench migrate` to add/backfill the estimate fields.


### Blank-row preview compatibility

`calculate_uom_pricing_line` delegates to `get_pricing_preview`: blank/zero
quantity returns `pending: true` with null quantities/rates/amount, avoiding an
error dialog while an Item is selected before Qty is entered (including older
cached Desk scripts). `get_pricing_line` stays strict for saved transactions.
Receipt/Delivery preview effects skip non-positive quantities and pending results.

## Configurable Item code patterns (2026-11-03)

`item_naming.py` and **UI Item Code Rule** opt exact Item Groups into server-side
code templates combining scalar Item fields (`{item_group}`, `{custom_project}`)
and effective UOM parameters (`{param.L}`). Use live metadata, no eval/Jinja.
The rule is disabled by default. Item fields may be combined without pricing.
Unsaved Item parameters resolve by current override/group rule; mapped fields win.
Numeric tokens normalize trailing zeroes. Missing values stop naming; duplicate
combinations use native duplicate-key rejection, never invent a suffix.

`before_naming` caches the generated code, `autoname` reasserts it after the stock
Item controller, and `validate` covers Document Naming Rules bypassing autoname.
Reasserting identity also resets child parent links. Existing Items, imports and
cutting-generated Items keep their codes. Customer hooks in `addsol_nl_custom`
defer naming when configured but retain plate weight/default logic. Deploy both
apps and migrate ERP UI to install the new DocType. Desk provides a token picker
on the rule and Generate Item Code on new Items. No React source/bundles change.
Local coverage: `python3 -m unittest discover -s tests -v`; site-backed creation
with both apps still requires deployment verification.

## One enabled pricing rule per group; consolidated naming (2026-11-03)

Supersedes the standalone naming configuration above: **UI Uom Pricing Rule**
now has `enable_item_code` / `item_code_pattern`. Save validation enforces one
ENABLED rule per Item Group, independent of pricing UOM. Disabled records remain.
Activation takes a common Item Group lock plus a current locking rule read to
avoid stale transaction snapshots during concurrent saves. Read-time resolution
also rejects legacy duplicates, including explicit Item override rule lookups.
The Desk group-rule endpoint delegates to this strict resolver.

Naming uses the same effective override/group pricing rule and its parameter
namespace. It does not fall back to a different naming rule when an override
has naming disabled. The token picker is on the pricing rule and uses its unsaved
parameter rows. `UI Item Code Rule` is retained as a read-only historical archive.
`migrate_item_naming_to_pricing_rule` copies enabled legacy patterns only onto a
single enabled pricing destination; missing/ambiguous/conflicting destinations
stop migration for review, with legacy data intact. Both naming and pricing
switches on the rule are opt-in. Global buying/selling pricing switches do not
control naming. Existing Item codes/snapshots are never rewritten.

### Obsolete naming DocType removed

The standalone `UI Item Code Rule` source files are removed. Upgrade patch
`remove_legacy_item_code_rule` runs after `migrate_item_naming_to_pricing_rule`
and deletes the old DocType metadata through Frappe, so it disappears from Desk.
The patch is a no-op when absent. The earlier transfer still protects enabled
legacy settings on upgrades. New installations only get UI Uom Pricing Rule.

## Store Work Order references (2026-11-05)

Store Material Request forms now expose an optional Work Order selector, saved
as `custom_store_work_order`, restored on edit. Stock Entry shows the selector in
setup as well as the existing submit dialog. `loadMappedDocument` preserves the
mapped header reference. `storeWorkOrderFields` routes manufacturing purposes
and Material Transfer to standard `work_order`, and other purposes (especially
Material Issue) to the Store reference. ERPNext's `validate_work_order` clears
standard `work_order` for Material Issue, so using it there loses the selection.
This reference does not turn an ordinary issue into manufacturing consumption.

The Link Custom Field is created on Material Request and Stock Entry by
`add_store_work_order_reference`, registered for upgrades and fresh installs.
It remains copyable so ERPNext's MR -> Stock Entry mapper carries the header.
Deploy requires `bench migrate`. Existing en/hi/ar Work Order labels are reused.

Checks: targeted ESLint, production build, Work Order payload assertions passed.
Broader rules smoke: 592 passed / 21 failed; Store SSR: 124 passed / 2 failed
in checks outside the new behavior. Live-site save/reload and issue submission
remain pending.

## Physical QR labels, scanning and public item preview (2026-11-05)

`item_qr.py` signs receipt-row/unit and serial locators with HMAC-SHA256 using
the site encryption key. `/item-preview` is a no-cache guest website route; it
accepts only verified signatures and renders an explicit projection of Item,
dimensions/UOM, batch/serial, supplier display name, project/work-order IDs and
submitted inspection status. No arbitrary-ID guest resolver/API, raw document
payloads, costs, warehouse/balance or attachments. Output is HTML-escaped and
noindex/no-referrer. Receipt sources must remain submitted. Serial labels use
known source documents and bounded source-serial lineage for supplier context.

Receipt and offcut label generators now use the public link. The authenticated
`resolve_item_qr` endpoint also parses existing receipt/offcut URLs without ever
fetching them; it rejects foreign hosts and validates source read permissions,
serial/batch Item ownership and receipt-row membership. Supplied legacy qty is
ignored. New signed quantities are in stock UOM; serial labels are one stock unit.

`ItemQrScanner` reuses Frappe's same-origin html5-qrcode asset (camera HTTPS),
provides paste/USB input and stops the camera on close/success/unmount. Store
Material Issue has a scanner after warehouse selection. `itemQr.js` counts
scanned units, rejects duplicates, other batches on the same Item row and serials
from another warehouse, preserves MR linkage and sends standard serial/batch
fields so ERPNext builds the bundle. Scanned qty/UOM cannot be manually adjusted
or clamped; remove/rescan instead. Quality Inspection scanner fills item/tracking
and its source reference without bypassing document save/submit validation.
Old printed URLs work inside the scanner but must be reprinted for direct guest
preview. Existing Work Order changes in the working tree remain part of this
session. New UI strings are translated in en/hi/ar.

Checks: 68 local ERP UI Python tests; 13 customer-app tests; QR payload tests;
targeted JS/Python lint and production build. Phone camera, guest HTTP route and
live-site issue/inspection submission remain deployment checks.

### Public preview field expansion

User approved exposing remaining readable item context while keeping stock
quantities and pricing hidden. Public projection/template now also show item
description/group, brand/manufacturer, current serial and original receipt
warehouses (distinct labels), serial status, supplier ID, source type/ID/date,
PO/MR IDs, heat/batch dates, and inspection ID/type/date where present. Raw
quantities (including scanned label qty), balances, monetary values and pricing
fields remain excluded from the public payload. Description is stripped of HTML
and escaped. Other records' full payloads and private attachments are not exposed.

### Scanner asset origin in local Vite development

The QR decoder script must come from the Frappe backend origin, derived from
`VITE_API_BASE_URL`, rather than the Vite origin. `frappeAssets.js` resolves the
asset URL for absolute backend API bases and keeps same-origin deployments on
their own origin. This fixes localhost:5173 returning 404 for Frappe's bundled
html5-qrcode asset. Checks: asset URL assertions, targeted ESLint, production build.

## POS-style direct Store issue (2026-11-05)

`/store/direct-issue` reuses the Stock Entry engine with Material Issue fixed.
It is discoverable on the Store dashboard and through a Direct Issue header
action on `/store/indents`. Global setup stays open beside the item panel.
Only a source warehouse is required; Project, Work Order and Requested User
are optional globally and on every line. `directIssueLineFields` resolves
nullish line overrides against global defaults; explicit blank optional values
remain blank, and Use global details resets overrides. Stock is queried using
each line's effective warehouse. Scan quantities remain tied to scanned labels.

Header defaults are saved as `custom_store_project`, `custom_store_work_order`
and `custom_store_requested_by`. Effective line values are saved as standard
`s_warehouse` / `project` and custom Work Order / Requested User links. Direct
issues omit the native header Project so ERPNext's stock-ledger fallback cannot
reapply it to a line that explicitly cleared its Project. A direct-issue Check
marks provenance. Server validation requires Material Issue and source warehouses;
ERPNext continues enforcing stock/serial/batch and document permissions.

`add_store_issue_recipient` installs header and detail fields on fresh sites;
`add_store_issue_line_context` reruns it for upgrades that already recorded the
header patch. Deploy requires migrate. EN/HI/AR labels are supplied. Checks:
direct issue defaults/overrides, server validation, SSR screen and line rendering,
targeted lint, production build. Live site submission is pending.

### Public preview controller discovery fix

Frappe's WWW TemplatePage resolves `item-preview.html` to the Python module
`item_preview.py` (hyphens normalized to underscores). The original hyphenated
controller filename was ignored, producing `preview is undefined` on QA.
Renamed the controller to `www/item_preview.py`; the public URL stays unchanged.
Tests now import the normalized controller and execute get_context for valid and
invalid labels, including no-cache/error/header initialization. No QR reprinting
is required for this filename fix. Clear website cache/restart after deploying.

### QR ownership centralized in ERP UI

`item_qr.label_qr_svg_base64` now owns SVG QR rendering as well as signing and
public URL creation. Receipt labels call this helper. `addsol_nl_custom` only
passes an offcut serial locator to it; no customer-side QR rendering, public
route, preview API or signature implementation remains. The normalized public
controller is `www/item_preview.py`, with `item-preview.html` unchanged.
Checks: 77 ERP UI tests, 13 customer-app tests and touched Python lint passed.

### Public item preview visual refresh

The server-rendered preview now has a responsive item summary, semantic quality
badges, serial/location/supplier summary, native jump links and grouped detail
panels. Dimensions are prominent specification tiles; optional empty groups are
omitted. Invalid labels have a dedicated error/retry view. Mobile layouts stack
panels and retain wrapping for long IDs; print CSS omits navigation. All styling
is scoped to the preview and uses no external fonts/assets or new JS dependencies.
The projection/signature/public access rules remain unchanged; quantities and
prices are not rendered. Controller suppresses Frappe's duplicate page title.
Checks: 82 Python tests, sandboxed template rendering (full/sparse/rejected/error/
HTML-injection cases), touched Python lint. Visual browser verification was not
available in this session; actual-device verification remains pending.

## Preserved historical UOM contracts (2026-11-09)

`pricing_contracts.py` resolves `preserve_contract` pricing snapshots only from
persisted matching rows or submitted upstream buying rows (SQ → PO → PR → PI).
Client-supplied JSON cannot opt into historical pricing. NL's legacy-Kg retirement
patch creates these frozen snapshots; new standalone rows keep live Item rules.
Partial deliveries prorate copied source measures while respecting explicit
measurements. Receipt line previews and mapped PO lines retain the frozen UOM.
Do not replace the historical snapshot with today's Item rule during save.

## Compact print dimensions (2026-11-09)

`print_dimensions.pricing_dimensions` is registered as a Jinja method and reads
snapshot parameter symbols/values/units in configured display order. Output uses
short symbols, e.g. `L 2 m × W 1250 mm × T 10 mm`. Never look up current Item values
for a historical print. Item-entered parameter units are frozen as `parameter_uoms`;
parameters resolved from native Item fields retain their rule unit. A read-only
`custom_pricing_dimensions` Small Text column supports Print Format Builder and is
backfilled from snapshots by `add_pricing_dimensions` (also runs after_sync).

Legacy NL print correction: snapshots may carry an explicit display_dimensions
string sourced from Item geometry during the customer migration. The shared print
formatter prefers it to pricing parameters, and preserved-contract saves retain
it. It affects display only; never replace the frozen financial/cutting params
with this text or re-resolve the current Item rule for historical contracts.

## Dimension-only pricing parameter display (2026-11-09)

Pricing Parameter has an `is_dimension` checkbox, default off. Formula inputs
remain available regardless of this flag; only checked parameters are printed as
dimensions. Freeze flags with rule params in snapshots. For older snapshots with
no flag, recognize only known Item geometry data_source fields (length, width,
thickness, diameter), not labels/symbols/UOM guesses. Explicit off always wins.
`classify_dimension_parameters` seeds existing known geometry parameters once and
refreshes stored dimension displays. Other custom geometry must be checked by the
user for new snapshots. Legacy NL display_dimensions continues using its explicit
Item-derived T/L/W text without exposing calculation factors.

Dimension display now contains values and their units only, with no parameter
symbols. is_dimension still controls inclusion; configured order is unchanged.
`refresh_pricing_dimension_values` updates persisted builder displays without
repricing. Explicit legacy display_dimensions is refreshed by the NL patch.

Desk draft-row rate editability must resolve Item pricing independently of the
estimate quantity. A new item's custom_pricing_uom may still be empty when its
child form opens. `refresh_pricing_editability` performs a read-only lookup then,
with stale Item/row/request guards; it does not dirty the PO. Keep expanded child
form rate/actual controls in sync with inline grid editability. Submitted rows
remain locked, as do Items without enabled UOM pricing.

## Shared Desk Pricing Details layout (2026-11-09)

`setup.uom_pricing_layout.execute` applies the same child-form section across all
ITEM_TABLES from add_uom_pricing_rate_field. Left: native rate, rate per UOM,
estimated amount, native amount. Right: pricing UOM, chargeable qty, dimensions,
estimated chargeable qty; snapshot remains hidden. Missing native fields are
omitted. Preserve native rate permissions for ordinary Items. Dimensions is an
inline Items grid column (2 units), Rate per UOM remains in_list_view. Existing
personal grid column selections may still take precedence.
The helper creates two layout breaks and updates field_order from live metadata,
preserving unrelated fields and section order. It runs as a patch, after_sync
and after_migrate; reruns must remain stable. Customer NL layout hooks may reorder
whole quantity sections afterward but retain the shared pricing block.

## Project manufacturing workspace (2026-11-17)

Production → Project manufacturing (`/production/projects/:project`) provides
project selection, project/BOM creation, native Production Plan previews from
project BOM, submitted project Sales Order, or Manufacture Material Request.
MR lines are restricted to the selected project after the native mapper runs.
Full raw requirements and warehouse availability come from ERPNext's native
material calculator; source/FG warehouses and planned start are required.
Draft plans open the normal workflow-aware form for review/submission. Submitted
plans generate draft work orders with explicit source/WIP/FG warehouses and
transfer against Work Order. Generation locks the plan and refuses existing
non-cancelled orders (native MR planning does not subtract draft orders).
No custom DocTypes or migrations were added.

Permission-checked endpoint inventory in `api.py`:
- `get_project_manufacturing(project)`: project read; each related parent uses
  permission-filtered lists and document read checks, including job cards.
- `get_project_production_preview(...)`: project/source/BOM/Item/Bin/warehouse
  read and Production Plan create; returns an unsaved standard document.
- `create_project_work_orders(...)` (POST): plan write, project read, Work Order
  create and company leaf warehouse validation; native controller owns mapping.
- `get_project_material_transfer(work_order)`: WO read and Stock Entry create;
  maps outstanding production quantity or resumes an existing visible draft.
- `start_project_production_job(args)` (POST): Job Card write and WO read;
  project-plan jobs transfer all remaining raw materials to WIP atomically
  before opening the timer. Stock create/submit permissions and native stock
  validation apply. Tracked items, existing transfer drafts and active stock
  workflows require a reviewed/submitted transfer first. Non-project jobs retain
  native behavior. Time-log completion/pause still use the standard endpoint.

The workspace shows work-order completion and nested Job Cards on a Gantt
(planned/actual dates, statuses, quantities and logged execution minutes).
Running job elapsed minutes refresh every 30 seconds. Existing preview modals
provide execution actions; the first job selection now includes Submitted and
Material Transferred cards and lets the server validate material/sequence rules.
Project, BOM, Production Plan, Work Order and Stock Entry forms/lists live under
an allow-listed production route guarded by Project read via the `manufacturing`
access key. Stored Project forms link back to their manufacturing workspace;
BOM creation from the workspace prefills project/company.

### Finished goods progress board

Production → Finished goods progress (`/production/finished-goods`) is a
read-only view backed by `finished_goods_board.get_board`. The endpoint lists
parents through Frappe permissions and checks each document before reading its
children. Submitted sales-order lines enter when the line belongs to the
`Finished Goods` item group or a readable descendant, even before a BOM exists, or when a readable,
active submitted BOM exists for the item and company. Visible work orders without a compatible
sales line appear individually. A sales line and its work orders are combined
only when the item and stock UOM match. Sales-order quantities use `stock_qty`,
and completed quantities use work-order `produced_qty` in stock UOM.

Visible completed quantities can prove a requirement complete, but a user may
not see every related work order. The board labels the total as visible and
does not claim an exact outstanding quantity. Job-card quantities are displayed
per operation and are never summed into an in-progress quantity: the same
units may pass through multiple operations. The board currently loads all
visible source records on refresh; validate performance with production-sized
data before relying on it for large installations.

Planning is divided into pending planning, draft plan and ready for production
using visible non-cancelled Production Plans and Work Orders. An unknown state
is shown when Production Plan read permission is absent. Cards are sorted by
the most recent visible related document modification, not a certified
completion date. Completed cards show item-level Bin on-hand stock in readable
warehouses, not inventory allocated to the sales line, and sales-line delivery
quantities in the sales UOM. The board shows ten completed cards initially;
the history dialog paginates the already-loaded results in the browser. This
does not yet bound server reads for sites with a large completed history.
On desktop the board fills the available list area; planning subsections share
that height and scroll independently when expanded.

Validation: 20 new backend unit tests and timeline assertions, targeted ESLint,
Ruff and frontend production build. Full Python discovery has a missing-Frappe
import error in existing `test_essl_import`; broader rules smoke reports 591
passes / 22 failures in existing assertions. Live ERPNext document submission,
stock ledger and browser execution still need deployment verification.

### Projects module and project overview (2026-11-17)

Projects is now a separate home tile and sidebar module at `/projects`. Access
uses the existing server-authorized Project read (`reports.manufacturing`);
MODULE_ACCESS.Projects selects only that permission with `permissionKeys`, so
unrelated report access cannot grant Projects. Direct routes retain the
allow-listed DocumentGuard and server document permissions.

The landing page has Active/Inactive tabs backed by native Project.is_active
(`Yes`/`No`, independent of Open/Completed/Cancelled status), search by ID/name,
permission-filtered counts and 20-row server pagination. Tab and page are stored
in the URL. New Projects default Is Active to Yes.

`/projects/view/:project` shows a project overview, active linked BOMs, Edit
Project, Create BOM and Start Production Planning. BOM creation carries the
project/company into the standard form. Existing manufacturing runs under
`/projects/view/:project/manufacturing`; its material and execution behavior is
unchanged. Project/BOM saves return to the overview, while plan/work-order/stock
saves and submissions return to that project's manufacturing screen. Legacy
production project entry URLs remain supported.

Checks: targeted ESLint and production build passed; `.smoke-tmp/projectcheck.jsx`
checks fail-closed module permissions, route matching, and both list tabs rendered
in EN/HI/AR. Interactive browser/live-site verification remains pending.

### Projects visual consistency correction (2026-11-17)

Projects now uses the same ListLayout/ActionBar/DataTable/ListRow/Pagination
components as Material Requests and other standard lists. Active/Inactive uses
the shared pill treatment in the list's tab strip; New/Refresh are header actions
rendered by ActionBar. Desktop columns show project name/ID, company, customer,
status badge, completion and due date; mobile uses compact ListRows. Shared list
skeleton/error/empty states replace the custom card grid and free-standing controls.
ActionBar owns search debounce; its initial empty emit must not reset URL pagination.

Project overview now uses standard ModuleGrid action tiles and DataTable for
BOMs, with Edit in the page toolbar and company/ID in the header subtitle. Removed
the repeated project heading and custom rounded action cards. Navigation and
manufacturing behavior remain unchanged. Targeted ESLint, EN/HI/AR SSR checks,
permission/route checks and rebuilt production assets pass. Browser visual checks
remain pending.

### Production planning visual consistency (2026-11-17)

Project manufacturing now uses DashboardShell and shared FormSection/FormField/
FormSelect controls. The header owns Back to project, Refresh and the context-
sensitive Preview/Save draft action; removed the repeated project heading and
standalone buttons. PlanningContent renders native material previews through
DataTable, and plans/work orders use DataTable on desktop and ListRow on mobile
with shared StatusBadge tones. Row actions stop propagation so creating orders
or preparing a transfer does not also open the underlying document. Timeline
remains in a standard form section. Backend planning, stock and execution
contracts are unchanged. The material request UOM column displays request UOM
before falling back to stock UOM.

Checks: targeted ESLint and production build pass. Project SSR checks now render
the loaded planning view, BOM source, raw-material preview, plans and work orders
in EN/HI/AR, alongside existing project permission/route checks. Interactive
browser verification remains pending.

### Standard BOM form layout (2026-11-17)

BOM continues using GenericForm's metadata, complete document payloads, validation,
attachments and workflow-aware lifecycle. Its presentation now uses a single
stack of shared FormSections: details, raw materials, operations, scrap/loss,
costing/currency and remaining native/custom fields. Details/materials default
open; errors still expand their section. BOM uses the shared 1600px page width.
Removed stray JSX text `return (` from the generic form's final render.

`pages/Projects/bom/layout.js` preserves every visible metadata field exactly once.
BOM child-table grids use compact column sets, with all remaining fields available
through the standard AppModal/Edit row surface. Structural metadata fields no
longer become bogus text-input columns in BOM child tables. Compact behavior is
opt-in on ChildTable, leaving other doctypes' grids unchanged; row updates still
use the complete column metadata for fetch_from and quantity/rate calculations.

Checks: targeted ESLint, production build, and EN/HI/AR SSR checks for field
preservation and compact materials passed. Existing project/planning render and
permission/route checks also pass. Interactive browser verification remains pending.

### BOM tabs restored (2026-11-17)

User prefers less vertical scrolling. BOM layout now places each group in its
own shared tab (Details, Raw Materials, Operations, Scrap/Loss, Costing, Additional
Details when present). Compact child rows and full Edit dialogs remain. Existing
generic tab error navigation and field preservation continue to apply. Updated
layout/render checks, targeted lint and rebuilt production bundle pass.

BOM tab styling now matches the standard list/Production status pills: compact
rounded labels, primary-tinted active state and shared tab-strip spacing. Removed
the custom rectangular tab treatment and underline for BOM only; keyboard tab
navigation and validation badges remain. Targeted lint and production build pass.

BOM tabs and content now share one bordered surface. Removed the Tabs root gap,
content top padding and inner section margin/ring for BOM, eliminating the detached
space beneath the tab strip. Other forms retain their existing spacing. Targeted
lint and production build pass.

BOM tab preference updated: rectangular tabs with a tinted active background and
primary bottom border replace pills. The strip remains flush with its content
panel. Targeted lint and production build pass.

Fixed duplicate compact-child-row View/Edit action: the mobile button had been
inserted directly inside the desktop tr, alongside the proper desktop action
cell. It now lives only in the mobile card. SSR assertions enforce one action
per row in each layout and valid table-cell placement. Targeted lint, project/BOM
SSR checks and production build pass.

## Production planning stepper (2026-11-18)

Production Planning uses the shared FormStepper with Setup, Materials Review,
Production Plans, Work Orders and Timeline. Only the active step renders. The
validated `step` query parameter preserves browser navigation and allows existing
plans/orders to be opened without creating a new plan. Setup Next fetches the
native preview and advances only on success. Materials Review offers Save draft
and review; order creation advances to Work Orders. Toolbar Preview/Save actions
appear only on their relevant steps, and navigation is disabled while busy.
Form values/previews stay in the parent while changing steps; edits invalidate
the preview as before. Generic plan/work-order/stock saves/submissions return to
the relevant plans/orders step. Backend contracts are unchanged.

Checks: targeted ESLint, production build, EN/HI/AR SSR assertions confirming
step-specific content isolation, plus existing project/BOM checks pass. Browser
interaction remains a deployment verification.

## Optional Material Request pricing rate (2026-11-18)

Fixed `_apply_uom_pricing` rejecting Purchase Material Requests whose rate per
pricing UOM is blank/zero. Material Requests are unvalued requisitions: unpriced
rows now skip UOM repricing/measurement enforcement and retain native line values.
Rows with an explicit rate still use strict pricing, and negative rates remain
invalid. Other buying/selling documents retain mandatory pricing rates. This is
a server-side fix for both Desk and SPA, including draft save and submission;
no migration or frontend rebuild is needed. Deploy backend code and restart the
Frappe processes. Ruff and all 26 pricing unit tests pass, including mixed-rate
requests, blank/zero values, direct-entry measurements and priced-document guards.
Live-site save/submission remains unverified.

## Live pricing-rule dimensions for MR prints (2026-11-18)

User explicitly prefers current Item pricing-UOM dimensions for Material Request
printing. New registered Jinja method `item_pricing_dimensions(item_code)` checks
Item read permission, delegates effective Item override/group rule and parameter
resolution to `get_item_pricing`, then uses the shared formatter for dimension
flags, display order, values and units. No hardcoded Item geometry fields and no
rate/actual measurement are required. It returns blank without an effective
pricing UOM/rule. Existing `pricing_dimensions(row)` retains historical snapshot
semantics for other prints. Deploy/restart to refresh Jinja hooks; no migration.
All 12 dimension unit tests and touched Python lint pass.

## Persist Material Request dimensions without a rate (2026-11-18)

Material Request Item already participates in the shared Dimensions field/layout
installation. UomPricingMaterialRequest.validate now fills that saved field after
native validation/pricing using `set_material_request_dimensions`. It resolves
the effective pricing-UOM rule and parameter values independently of rate,
measured quantity, global buying-pricing switch and request purpose. Only configured
dimension parameters are displayed in configured order/units. Removed items or
missing rules clear stale dimension text. It does not change rates, amounts or
measurement quantities. Prints can use item.custom_pricing_dimensions directly.
Existing draft requests populate on their next save; no submitted-history backfill
was added. Migrate ensures shared custom fields/layout exist, then restart after
deployment. All 15 dimension and 26 pricing tests plus touched lint pass.

## Unpriced RFQ Supplier Quotation drafts (2026-11-18)

RFQ invitation sending maps and inserts draft Supplier Quotations before suppliers
provide prices. `_apply_uom_pricing` now allows blank/zero pricing-UOM rates on
native draft Supplier Quotations, like unvalued Material Requests. Explicit rates
still trigger full pricing/measurement/tolerance validation; negative supplied
rates are rejected. Submission (docstatus 1) remains strict. The public supplier
response handler sets an internal require_pricing_rates flag before saving, since
supplier responses remain native drafts pending buyer approval but must validate
entered prices at response acceptance. Other financial documents are unchanged.
31 pricing regression tests, touched lint and supplier module compilation pass.
Backend deploy/restart required; no schema migration or frontend rebuild.

## Supplier response pricing-unit labels and live amounts (2026-11-18)

OTP-authenticated supplier response form projects each invited item's effective
pricing UOM, formula baseline line quantity and existing measured override through
`_supplier_pricing_context`; no rule formula/parameter data is exposed. It does
not accept a caller-selected Item or quotation. Rate-per-UOM controls show a
per-row suffix (/Kg, /Ltr, etc.), including accessible labels and review labels.
Removed the first item's UOM from the shared native rate header, since mixed
UOM rows may differ.

New standalone pricing-preview.js computes display-only converted rate (per
requested UOM) and amount from entered rate and line chargeable quantity. Formula
baseline is supplied by the server; Direct Entry waits for a measurement. Blank
rates show pending, zero measurement uses the formula baseline, existing saved
measurement is respected if not editable, and nonfinite/negative inputs do not
produce totals. Calculated columns update on input/change and are included in
review. These values are never posted as authoritative rates/amounts; native
server pricing/tolerance/tax validation remains unchanged. The UI labels them
pre-tax previews. Public asset cache versions bumped to v10.

Checks: preview arithmetic tests (Kg/Ltr, measured/direct/formula, ordinary rates,
blank/invalid inputs), four backend projection tests, all 31 pricing regressions,
Python lint and JS syntax pass. Browser/OTP flow verification remains pending.
Deploy public assets and backend, restart and clear website cache. No schema change
or SPA rebuild is required for this standalone supplier page.

## Supplier rate-field editability (2026-11-18)

Supplier response input payloads now apply per-row rate editability: an effective
active pricing-UOM rule locks native rate, while ordinary items lock rate per
pricing UOM. Locked fields are not mandatory and are omitted from submitted input
payloads. Browser controls use readOnly/aria-readonly and subdued styling; the
native rate display updates live from the pricing preview. Review reflects the
calculated rate. The server independently re-resolves the rate mode for each
invitation item, excludes the locked field from allowed/required inputs, and
rejects attempts to submit it. Existing buyer field restrictions are preserved.
Public asset version v11 invalidates old scripts. Seven projection/editability
unit tests, preview arithmetic checks, Python lint and JS syntax pass. No schema
change or SPA rebuild; deploy/restart backend and clear website cache. Live OTP
interaction remains unverified.

## Supplier Quotation GST calculation order (2026-11-18)

Addressed the supplier response CGST/SGST mismatch by applying UOM pricing before
native Supplier Quotation.validate, using the new recalculate_totals=False option.
Native validation then computes taxes from final rates; removed the explicit
premature calculate_taxes_and_totals call from supplier response submission.
Other document controllers retain existing calculation order. GST validation,
tax rates and rounding tolerances are not bypassed or changed.

India Compliance's upstream validate_transaction updates taxable values and
item GST details; ItemGSTDetails validates GST amounts against taxable_value:
https://github.com/resilient-tech/india-compliance/blob/version-15/india_compliance/gst_india/overrides/transaction.py
Production's exact v15.29 implementation/error path was not available locally,
so full production verification is still required. Regression simulates native
GST calculation seeing final converted rate and confirms one native tax pass.
33 pricing tests, seven supplier-context tests, preview arithmetic, touched lint
and diff checks pass. Backend deploy/restart only; no schema/frontend change.

## Production traceback: GST details fail in before_save (2026-11-18)

Production traceback confirms india_compliance.update_gst_details runs in
before_save and rejects CGST/SGST on all 19 rows, after controller validate has
finished. The previous pricing-order fix alone did not cover this stage.
Supplier Quotation validation now refreshes taxable values after native validation
using optional India Compliance update_taxable_values. This delegates base-currency,
charges/discount allocation to the provider, rather than scaling GST fields or
changing tax rates/tolerance. Sites without India Compliance skip the integration;
provider failures propagate. 34 pricing tests and touched lint pass, including
provider delegation/failure and lifecycle order. Exact production integration
still requires verification after backend deployment/restart.

## GST failure evidence after production source confirmation (2026-11-18)

User confirmed the production override includes both prepricing and regional
refresh; before_save is solely India Compliance update_gst_details. These facts
do not yet establish the remaining mismatch cause. Added narrowly scoped failure
logging to _save_public_doc for Supplier Quotation GST amount mismatch exceptions.
It logs only explicit document/item/tax numeric fields and item-wise tax details
(no session/token/request/contact payload) to the site's supplier_quotation_gst.log.
File logging retains the failed in-memory amounts after the DB rolls back; old
saved draft SQL values cannot show that state. Original validation errors and
session restoration remain unchanged. Eight supplier-context/diagnostic tests and
lint pass. Need production diagnostic output before another calculation change.

## Confirmed production GST root cause: duplicate tax rows (2026-11-18)

User's failed-state diagnostic for PUR-SQTN-2026-00004 contains FOUR On Net Total
tax rows: CGST 9% twice and SGST 9% twice. All have identical item-wise maps.
Row 1 taxable 21046.64 expects each tax 1894.1976, while each stored item GST
amount is 3788.396 (double). Base net 1798958.38 gives each 9% tax 161906.25;
with one CGST and one SGST row total is 2122770.88, versus logged 2446583.38.
This is a duplicate-tax configuration/document issue, not rounding. Correct draft
tax rows through ERPNext and inspect its selected Purchase Taxes and Charges
Template; no automatic deletion of financial tax rows or tolerance relaxation.
The native set_taxes path skips populated tax tables, so the earlier second
set_missing_values call alone does not establish where duplication originated.

## Shared saved quotation comparisons (2026-11-20)

Saved evaluations are shared across owners for Purchase User, Purchase Manager,
and System Manager. Purchasing readers still need access to all source Supplier
Quotations and the Company; System Manager/Administrator have administrative
access. Purchasing roles can create snapshots through the comparison service
and edit decision notes; delete/share are reserved for System Manager. Existing
snapshot, source, company, and AI fields remain immutable. Raw AI requests remain
owner restricted. The list endpoint and Desk permission query no longer filter
by owner. The post-model-sync share_quotation_evaluation_permissions patch also
adds unrestricted supported-role permissions when Custom DocPerm masks defaults,
preserving other custom roles/levels. Deploy with bench migrate and restart.
Validation: 34 quotation tests pass; backend-only change, no frontend build.

## BOM creation starting points and reusable templates (2026-11-20)

Project Create BOM now opens `/projects/view/:project/bom/create`, offering
predefined template, copy existing BOM, and fresh BOM. All paths use the standard
native tabbed BOM form for review/save; source documents are never changed.
New UI BOM Template DocType and three dedicated child DocTypes store optional
finished Item, quantity/UOM, raw materials with conversion factors/subassemblies,
routing/operations, scrap/loss, and costing preferences. Manufacturing User,
Manufacturing Manager and System Manager can manage templates; only System
Manager deletes them. Templates have enabled/company filters and standard
metadata-based list/forms. New template carries the selected project company.
No example templates or fictitious items are seeded.

`get_project_bom_draft` authorizes Project read, BOM create and source read;
rejects cross-company/cancelled sources and disabled templates. Native copy_doc
copies BOMs; explicit business-field mapping copies template child rows without
parent identities. If a template specifies Routing without explicit operations,
read-authorized Routing operations populate the draft. New BOM is active,
non-default, draft, linked to the current project, and exploded items are rebuilt
by native save. A failed copy returns to selection instead of a blank form.
Native BOM save/submit permissions and validation remain authoritative.

Checks: seven draft preparation tests and 20 manufacturing tests pass, targeted
ESLint/Ruff, EN/HI/AR project/BOM selection/render/route checks, production build.
Deploy with bench migrate to install template DocTypes, restart and refreshed
frontend assets. Actual site save/submission requires deployment verification.

### BOM Template form matches BOM design (2026-11-20)

BOM and UI BOM Template now share the same presentation flag in GenericForm:
1600px width, rectangular active tabs, flush tab/content border, no detached
section spacing, and compact child tables with full row editing. Template uses
buildBomLayout's Details / Raw Materials / Operations / Scrap / Costing grouping;
template name, enabled and description live in Details, with all fields retained.
Dedicated template child column mappings mirror native BOM material/operation/
scrap grids. Loading/copy/save logic remains doctype-specific. Targeted ESLint,
EN/HI/AR project/BOM/template field-preservation checks and production build pass.

### Routing operations follow With Operations (2026-11-20)

BOM and template forms now load Routing operations when routing is selected with
With Operations enabled, or when enabling the checkbox with a routing selected.
Copies contain only business fields, never Routing child parent/name identities.
Changing routing replaces operations; clearing it clears rows. Checkbox off hides
routing/operations/operation settings without erasing manual rows in the form.
Pending routing requests disable Save and operation editing; request sequencing
rejects stale responses after a selection/toggle/document change. Load failure
clears routing/rows and shows the error. Template validation no longer forces
With Operations on; template-to-BOM preparation respects the flag and skips
routing/operations when off. Eight draft tests, EN/HI/AR project/BOM smoke plus
routing copy/visibility assertions, targeted lint and production build pass.

### BOM Template naming series (2026-11-20)

New templates use native naming_series `BOM-TPL-.YYYY.-.#####`, for example
BOM-TPL-2026-00001, instead of hash IDs. Series selector is in the shared Details
tab; template_name remains the display title. Post-model-sync patch backfills
missing series on existing templates without renaming their IDs/references.
Run bench migrate when deploying. Targeted lint, existing project/BOM/template
render/field-preservation checks and rebuilt production assets pass.

### BOM finished item from project sales orders (2026-11-20)

The BOM Item field offers Select from project sales orders when a Project is set.
The modal lists item/name, order reference and ordered qty/UOM. Selecting fills
Item and stock UOM through the existing form handler, preserving BOM base quantity
and raw material proportions. The ordinary item search remains available.
`get_project_bom_sales_items` checks Project/BOM/Sales Order read, queries only
permission-filtered submitted non-Closed orders in project/company, verifies
parent reads and Item read, and excludes disabled, variant-template and non-stock
items. Picker errors/empty states do not fall back to unrestricted items. Nine
BOM backend tests, targeted lint, project/BOM smoke and production build pass.

### Conditional BOM quality inspection template (2026-11-20)

BOM presentation hides quality_inspection_template unless
quality_inspection_required is enabled (numeric/string checkbox values supported).
The requirement checkbox remains visible; toggling it updates template visibility
immediately. Existing stored template selection is retained when hidden. Targeted
ESLint, project/BOM smoke plus visibility assertions and production build pass.

### Child tables scroll within their rows (2026-11-20)

Shared ChildTable now caps desktop and mobile row areas at min(28rem, 60vh),
scrolling long operations/materials/other child rows internally. Add Row toolbar
stays outside scrolling; desktop column headers are sticky. Desktop horizontal
and vertical scrolling share one Table container to avoid nested overflow hiding
the sticky header. Scroll regions are labelled and keyboard focusable. Shared
Table accepts optional containerClassName/containerProps; other tables retain
existing defaults. Targeted lint, existing project/BOM rendering checks and rebuilt
production assets pass.

### Full BOM and per-material-row file uploads (2026-11-20)

BOM is now seeded into the existing attachment policy with optional private
BOM_FILE documents/drawings (PDF/images/Office/CSV/CAD, max 20 MB; native site
restrictions still apply). Whole-BOM toolbar uploads and each materials row's
Attachments action use the shared multiple-file panel. Save parent/row first;
unsaved rows display the standard save-first hint. Submitted/read-only forms
retain viewing but no upload/delete, matching existing attachment behavior.

File.ui_bom_item Data field (migration add_bom_item_attachment_reference) records
row scope while attached_to_doctype/name stay BOM, preserving private file parent
permissions. Upload/list require parent write/read respectively; row scope must
match a persisted BOM Item in that BOM's items table. Before migration row scope
fails closed. Whole-BOM list excludes row files; row panels filter exact row.
Existing deletion requires BOM write and the recognized document type marker.
No attachment is required by default; either scope or both may be used. Template/
BOM copies do not automatically copy file links. Run bench migrate to install
File field and seed policy. Existing admin policy choices remain unchanged.

Six scope/permission tests, four attachment settings tests, nine BOM tests,
EN/HI/AR project/BOM/item-action smoke, frontend lint and production build pass.
ui_documents.py retains its 20 existing lint findings, with no new finding codes
or counts. Live file upload/download needs deployment verification.

### Native BOM material rates and pricing-UOM costs (2026-11-20)

BOM form fetches material rates after material/cost-source edits (debounced,
stale responses ignored) and has Fetch material rates for explicit refresh.
Preview endpoint get_bom_material_rates checks BOM create/existing write,
Company/Project/Item/subassembly read and Price List/Item Price read for pricing.
It uses native BOM material details, currency and cost-source methods without
saving. Existing clean documents are not automatically repriced on opening.

UomPricingBOM extends native calculate_rm_cost: native valuation, last-purchase,
supplier/customer provided and subassembly costing stay intact. For Price List
rows with buying UOM pricing enabled, the configured formula computes pricing
quantity from stock quantity; optional custom_chargeable_qty is the measured
line total, required for Direct Entry. Native get_item_price date/general-party
filtering and packing validation find an exact pricing-UOM Item Price in the
selected buying list; blank/stock-UOM prices never masquerade as pricing-UOM
prices. Missing exact price fails explicitly. Converted per-UOM price × chargeable
qty / row qty gives standard rate; native precision/currency fields and aggregate
costs reflect it on save and native cost updates. This pricing configuration does
not itself store a price: admins must maintain Item Prices in its pricing UOM.

Migration add_bom_pricing_fields adds read-only pricing UOM, per-UOM rate,
calculated pricing qty and editable measured chargeable qty to BOM Item. Compact
rows show pricing UOM/per-UOM rate alongside native rate/amount. Deploy with bench
migrate and restart for controller override, plus rebuilt frontend assets.
Checks: 25 BOM backend tests, targeted lint, existing project/BOM render checks
and production build pass. Live ERPNext save/cost-update needs site verification.

### Sales order item delivery dates in BOM picker (2026-11-20)

Project sales-order item response includes each Sales Order Item.delivery_date.
Finished-product selection modal shows its labelled delivery date under order
and quantity, with an em dash when missing. No order-header fallback hides a
missing row date. Nine backend tests, touched lint and production build pass.

### BOM edit preserves fields that have defaults (2026-11-20)

Fixed GenericForm hydration dropping every metadata field with a default on edit.
Those keys were absent before saved data merged, hiding quantity/conversion_rate
and omitting them from save payloads. All editable metadata keys now initialize;
defaults apply only on create, saved values including zero/null win on edit.
Verified actual loader extracted in Node with saved quantity 42, conversion 83.25,
zero checkbox/null link plus new defaults. Targeted ESLint, project/BOM smoke and
production build pass.

### BOM operations edit preservation (2026-11-20)

Confirmed saved operations/row identifiers and With Operations hydrate intact
through the default-field loader fix. Child field renderer now displays zero
numeric values instead of blanks and respects string checkbox 0. Re-enabling
With Operations retains existing saved/manual operation rows; routing loads when
rows are empty or an actual routing selection changes. Existing project/BOM
smoke, targeted lint, actual edit-loader check with operation flags/zero rates/
sequence IDs and production build pass.

### Readable long item selections (2026-11-20)

Item LinkField dropdowns now widen to at least 560px where viewport permits,
clamp within mobile/desktop viewport, and wrap full item codes/descriptions.
Selected item code is shown in wrapping helper text beneath the input and in its
tooltip. BOM/template finished item takes full form-row width; shared child-table
Item columns have 24rem minimum width with existing horizontal scrolling, and
item pickers span the row-edit dialog width. Search/commit behavior unchanged.
Targeted ESLint, project/BOM smoke and production build pass.

Long item selection alignment correction (2026-11-20): removed duplicate selected
item text below LinkField because it changed row heights/alignment. Wider wrapping
dropdown, input tooltip and wider item columns remain. ESLint and production build
pass.
## Work Order operation scheduling preferences (2026-11-27)

`add_operation_schedule_preferences` adds `custom_preferred_start` and
`custom_preferred_end` to Work Order Operation. They are draft-only preferences,
not the native calculated planned times. `PreferredScheduleWorkOrder` preserves
native sequencing and capacity scheduling, advancing the native earliest start
when the preferred start is later. Preferred end is a target, not an operation
duration or a hard reservation; a late calculated end raises a warning. The
embedded Work Order shows late targets after submission. The live child metadata
endpoint is needed because REST DocType metadata omits Custom Fields. Deploy with
bench migrate and restart; check for Work Order controller override conflicts with
other installed apps. Native scheduling and Job Card behavior require live-site
verification; the unit tests use a stubbed native controller.


## Optional operation approvals (2026-11-27)

BOM Operation and Work Order Operation have optional approval stage, role and
reason. The work-order mapper copies rules by source BOM and operation order;
work orders may adjust them before job cards are created. Job cards snapshot the
rule at creation and protect their approval and operation identity from direct
edits. The role-authorized approval endpoint records user and timestamp. The
job-card controller blocks starts or completion as configured, including native
job-card saves; the project start endpoint checks before attempting a material
transfer. No configured stage leaves native behavior unchanged. Existing job
cards are not retroactively assigned rules. Run `bench migrate` and restart
Frappe to install the custom fields and controller override. Site-backed and
browser verification is still required.

## Multiple operation approvals

Operation approval perspectives and instructions are managed as catalogues. New
Operation defaults are copied to newly added BOM operation rows; work-order
operation generation copies BOM rules by exact source row, and new Job Cards
snapshot the work-order rules. A rule records its point, perspective,
instruction snapshot, role and optional note. Before-start approvals block work;
after-work approvals require closed logs and completed quantity, block restart
and gate Job Card submission. Every approval is recorded independently and
approved work logs are immutable. Existing single-field rules stay supported in
place; they are not silently converted to a different approval point. Run bench
migrate and restart before use. End-to-end site verification remains necessary.

## Operation approval attachments

Approval rules optionally require evidence. `attachment_required` is copied from
Operation through BOM and Work Order into the Job Card rule snapshot; existing
rules default to off. The approver sends a file with the role-checked approval
request. The server checks the rule and upload before recording approval, saves
private evidence against the Job Card using Frappe's file manager, and records
its File ID on that individual rule. The requirement and evidence reference are
immutable through ordinary Job Card edits. Approvers need Job Card read access
and the configured role; they do not need Job Card write access to submit the
approval evidence. Both the SPA and Desk present the required upload. Deploying
requires schema migration and rebuilding Desk/frontend assets; live-site testing
is still needed.

## Job card approval transactions

Every new role-authorized approval writes a separate UI Operation Approval Event
in the same request transaction as the rule update. It snapshots the Job Card,
rule, point, instruction, perspective, role, approver, time, optional note and
File reference. Normal document edits and deletion are refused, and the history
endpoint checks read permission on the Job Card before listing its events. Job
Card handling and Desk expose the approval action and event history. Previously
approved rules remain visible but are not presented as reconstructed events.
The new event DocType requires bench migrate; live-site verification is pending.

## Routing approval defaults and BOM operation time

BOM validation converts incoming operation duration strings to finite numbers
before native ERPNext operation validation. Routing selection loads Operation
approval defaults into the unsaved BOM immediately; hidden row indexes preserve
the association when a routing repeats the same operation. BOM validation binds
those indexes to saved operation-row names and avoids copying defaults twice.
Deleting an unsaved operation updates its indexed approval rules. The approval
rule DocType change requires bench migrate; live-site verification is pending.

## Project draft BOM access

Project overview lists permission-filtered draft BOMs alongside submitted BOMs.
Draft rows resume inside the production-planning BOM step via the `bom` query
parameter. The workspace resolves that parameter only against its project's
readable draft BOMs; unavailable or submitted records do not open as drafts.


## Receive Material: invoice charges across purchase orders

Receive Material creates one Purchase Receipt containing the selected PO-linked
items. Each added PO must share the receipt supplier, company, currency,
and subcontracting context. The user can choose one receipt exchange rate even
when source POs use different rates. The supplier invoice supplies one
set of editable tax and charge rows; supplier tax rules (then the company
default template) prefill new receipts, and user edits are never replaced by
an asynchronous default lookup. PO-specific fixed charges are not prorated.
Receipt-level discounts also need invoice review when combining orders.
`purchase_receipt_totals.preview` checks receipt permissions and runs the same
validation and UOM-pricing hooks in a rolled-back savepoint; the form shows
only a result corresponding to the current payload. Saved documents remain
the authority for the final totals and stock valuation.


### Purchase Receipt inspection eligibility

The receipt's inspection action is shown only after item metadata confirms
`Item.inspection_required_before_purchase`, the flag ERPNext uses for incoming
purchase inspection. `get_item_uom_options` returns it with the same Item read
permission check as its UOM and tracking data. The frontend unwraps Frappe's
`message` response and verifies the item code before displaying the action, so
a stale or failed lookup cannot enable inspection for a different item.

The Inspection Pending report is a warehouse stock report: it does not filter
by that Item flag or completed inspection, and a balance remains visible until
it leaves the chosen warehouse. This is separate from receipt eligibility.

### QC stock transfer requests

A submitted Incoming Quality Inspection can request a Material Transfer with
separate accepted and rejected lines. The requester chooses quantities in stock
UOM and the source/destination warehouses. Creating the request never posts
stock; the existing Store queue maps and submits the Stock Entry. Serial/batch
identity is carried on the Material Request Item and checked again when a Stock
Entry is validated. One non-cancelled request is permitted per inspection.
`setup.qc_transfer.setup_qc_transfer_fields` creates the linking fields on
migration. The requester needs Material Request create and submit permissions;
active Material Request workflows are not bypassed and currently prevent this
automatic submission. Item availability and tracked quantities are checked when
creating the request and again by ERPNext when the Store posts the transfer.
