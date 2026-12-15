# UI Design Review & Consistency Standard — `erpnext_ui`

**Date:** 2026-12-10 · **Scope:** frontend (`erpnext_ui/frontend/`)
**Status:** Active standard — new UI must conform; see the phased migration
plan for work still in progress.

This document records the 2026-12 design review of the app and the rules it
produced. The app's foundation (Tailwind v4 + shadcn/radix, CSS-variable token
system, single app shell, shared form/list engine) is strong; the defects found
were **drift** — multiple parallel systems accumulating over time. Everything
here exists to stop that drift returning.

---

## 1. Design language (mandatory rules)

1. **Radius** — surfaces/tables/sections are sharp (`rounded-none`, the
   existing "Modulix" intent), controls use `rounded-lg`, badges are pills.
   Dialogs follow the control radius — they must not read softer than the
   chrome behind them. Never introduce a new radius value.
2. **Elevation** — one documented ramp per theme:
   canvas → surface → surface-raised → overlay. `--chrome`, `--sidebar` and
   `--card` derive from it. No literal `shadow-[…]` utilities in JSX; use
   `--shadow-soft` / `--shadow-strong`.
3. **Status colors** — `components/List/statusTones.js` is the single source
   of truth, fed by the `--bs-success/warning/danger/info` tokens. **No raw
   Tailwind palette classes** (`amber-*`, `emerald-*`, `red-*`, `slate-*`,
   `sky-*`, `green-*`, …): they bypass the user's brand-color theming and
   force per-site `dark:` corrections.
4. **Buttons** — shadcn `ui/button` only (via `lib/mapVariant.js` for legacy
   `btn-*` call sites). Raw `<button>` elements must adopt Button variants
   rather than hand-written classes. Success/warning styling comes from
   variants, never `bg-emerald-600`-style literals.
5. **Cards & tables** — the shared card surface is
   `rounded-none bg-card ring-1 ring-foreground/10` (in `ui/card.jsx`) with
   padding from a small token set; tabular data uses `ui/table` or
   `List/DataTable`. Hand-rolled copies are defects.
6. **Layout tiers** — exactly three container widths via the page wrapper:
   list/dashboard `max-w-[1600px]`, form `max-w-[1100px]`, reading
   `max-w-5xl`. Uniform top padding; no per-page ad-hoc spacing.
7. **Section headings** — one eyebrow style only:
   `text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground`
   (via `components/Section.jsx`). No hand-rolled heading variants.
8. **Grids** — one breakpoint convention per component family; mobile tile
   density is **2-up on every hub** (not just Home).
9. **States** — every data surface provides loading (skeleton by default),
   error + Retry, and empty-with-CTA; every async button has a busy/disabled
   state. A failed fetch must never render a blank body.
10. **Motion** — hover feedback is shadow/border-color change (no
    `translate-y` on cards); all animation respects
    `prefers-reduced-motion: reduce`.

---

## 2. Findings inventory (2026-12-10 review)

### P0 — correctness / polish defects

| # | Finding | Location |
|---|---|---|
| P0-1 | Placeholder `<title>erp-ui</title>`; no `theme-color`, no description, default favicon | `frontend/index.html` |
| P0-2 | No `prefers-reduced-motion` handling despite heavy transitions/hover-lifts | `src/index.css` |
| P0-3 | Dead weight: `bootstrap` + `bootstrap-icons` deps (never imported), `src/App.css` (unimported boilerplate), `ui/field.jsx` (0 imports), `ui/pagination.jsx` (0 imports) | `package.json`, `src/App.css`, `src/components/ui/` |
| P0-4 | ~1,600 lines dead legacy CSS incl. stray `background:#111827` on `.form-control` | `src/index.css` (legacy block), `:1019-1024` |
| P0-5 | Form load failure ⇒ blank body, toast only, no Retry (lists already have parity) | `components/GenericForm/index.jsx:1025-1030`, `:1473-1474` vs `components/ListLayout.jsx:123-133` |
| P0-6 | ESS `toastOnly` makes field errors `sr-only` — a dismissed toast leaves a red border and no message | `components/FormField/index.jsx:49` via `components/EssSectionTabs.jsx:29` |
| P0-7 | Production hub renders actions inline, breaking the `setHeader` bottom-toolbar contract | `pages/Production/index.jsx:69-80` |
| P0-8 | Hardcoded English in shared components (bypasses the 3-language contract) | `ui/dialog.jsx:81,121`; `GenericList:628,746-749`; `FormStepper:27,93`; `ChildTable:35` |

### P1 — design-system consolidation

| # | Finding | Location |
|---|---|---|
| P1-A | Radius incoherence: surfaces sharp, `Button rounded-lg`, `Badge rounded-4xl`, `DialogContent rounded-xl` — **done through Phase 3**: primitives (`Badge` → `rounded-full`, `DialogContent` → `rounded-lg`, attendance chips → `rounded-full`) and then every remaining `rounded-xl` surface (6 Approval preview panels, `ui/empty`, 3 ESSL-import panels, the ESS calendar day cell, MyTodos' Card override) → `rounded-none`, with Approval's icon tile + its skeleton → `rounded-lg`. Only shadcn's inert `inset`-variant class in `ui/sidebar.jsx` remains. **Still deferred:** ~115 `rounded-md` *controls* — migrating them to `rounded-lg` must be done control-by-control, because `rounded-md` is also used on panels that want `rounded-none`, so a blind find/replace would soften surfaces the language says are sharp | `grep -rn 'rounded-xl' src` (0 outside `ui/`), gated |
| P1-B | Dark mode = 4 undocumented elevations (body `#0a0f1a`, sidebar `#0b1220`, chrome `#111827`, card `#151b2b`); literal shadow sprinkles — **Phase 2** introduced the `--elev-hairline/soft/strong/up/lift/focus` ramp (light + dark) exposed as `shadow-*` utilities and replaced every literal shadow; the 4 dark surface hexes remain documented-but-unified for Phase 3b | `index.css` EFFECTS block; `ui/sidebar.jsx:497` (var-based, allowed) |
| P1-C | Status→color maps re-declared in ≥6 places; raw palette bypasses theming — **Phase 2**: `statusTones.js` is now the single map (ring shape + `STATUS_BADGE_OUTLINE` + `STATUS_DOT`), `Approval`/`DemoList`/`OvertimeLogs`/`ProjectHealthIndicators` consume it, and **zero raw palette classes remain in `src/`** (gated) | `components/List/statusTones.js`; gated by `.smoke-tmp/rules.jsx` |
| P1-D | 3 button systems; 81 raw `<button>`s; `mapVariant` hardcodes `bg-emerald-600` — **Phase 2** tokenized it (`ui/button` `success` variant, `mapVariant` returns `{variant:"success"}`). The 81 raw `<button>`s remain for a follow-up commit (shared components first: `Pagination`, `PageToolbar`, `GenericForm` stepper) | `index.css:526-652`; `src/**`; `lib/mapVariant.js` |
| P1-E | Hand-rolled cards and raw tables — **inventoried, not yet migrated (Phase 3b)**. Measured, not estimated: **≈105 card/panel surfaces**, of which **30 are byte-identical clones of `ui/card`** in 16 files and 6 are shared components (`ActionTile`, `StatCard`, the Approval tile, `FormSection`, `KanbanBoard`, GenericForm's shell); **27 raw `<table>`s in 22 files, none importing `ui/table`** (1 of them, `List/DataTable.jsx`, is a near-duplicate of the primitive). High-traffic split: Store 26, ESS/Attendance/Leave 17, Production 13, Purchase 5, Dashboard 3 | inventory in the Phase 3b plan; source: `grep -rn '<table' src` |
| P1-F | 3 container-width families + per-page ad-hoc top padding — **done in Phase 3**: `config/containers.js` declares exactly `list`/`form`/`read`, `PageContainer` wraps them, every page root interpolates the table, and `<main>` in `AppShell.jsx` supplies `px-4 pt-4 pb-4` for all three shell modes so a page starts 16px below the top bar on every route. Page-level `pt-1/pt-2/pt-4/py-6` roots removed (they were stacking on the shell's own padding, giving 8/16/24/40px); the ad-hoc `max-w-[1400px]` Store forms became the form tier | `config/containers.js`, `components/PageContainer.jsx`, `layout/AppShell.jsx`; gated |
| P1-G | 3 heading styles; grids use `sm/lg/xl` vs `md` vs mixed; mobile tiles 2-up only on Home — **done in Phase 3**: `Section` is the one eyebrow (`config/typography.js:EYEBROW_CLASS`, with `as`/`titleId` so heading semantics and `aria-labelledby` survive), Dashboard's two hand-rolled `h2`s now render through it, MyTodos shares the constant (its `h3` sits in a flex header where Section's wrapper would break alignment), and `ModuleGrid` defaults to `mobileCols={2}` so every hub matches Home. **Remaining:** 15 files still use `uppercase tracking-wide` at `text-[11px]` — those are FIELD labels, a different vocabulary, left to the Phase 4 field-label pass | `components/Section.jsx`, `config/typography.js`, `dashboard/ModuleGrid.jsx`; gated |
| P1-H | Subtitle hidden below `md`; breadcrumbs rendered twice — **done in Phase 3**: the subtitle now shows at every width (`shrink-0` + 45% cap, so a long one clips itself rather than squeezing the title), and the two byte-identical `<Breadcrumbs>` mounts collapsed into one | `components/PageHeader/index.jsx`; gated |
| P1-I | Home dashboard hand-rolls approvals cards duplicating `ActionTile` — **done in Phase 3**: both leads are `ActionTile`s. `ActionTile` gained `badgeTone: "muted"` (a `0 pending` count must not read as an alarm) and a `focus-visible` ring, since the raw `<button>` it replaced had one and a `div[role=button]` without one is invisible to keyboard users | `pages/Dashboard/index.jsx`, `components/ActionTile.jsx`; gated |

### P2 — experience upgrades

| # | Item |
|---|---|
| P2-1 | One loading language: skeletons by default; spinners only in-button; busy/disabled on all async buttons (double-submit protection) |
| P2-2 | Empty states with a CTA — `GenericList` passes no `emptyAction` |
| P2-3 | `tabular-nums` for all quantities/amounts/dates; single field-label vocabulary |
| P2-4 | Mobile header: show subtitle as a truncated line instead of hiding it — **done in Phase 3** (see P1-H) |
| P2-5 | List hover/focus polish; numeric column alignment rules |
| P2-6 | Card hover: shadow/border only (drop `translate-y`) |
| P2-7 | Remaining i18n gaps (en/hi/ar key parity) |
| P2-8 | (Stretch, separate project) ⌘K global command palette |

---

## 3. Migration plan (summary)

| Phase | Scope |
|---|---|
| 1 | P0 quick wins — dead code removal, blank-form error state, `prefers-reduced-motion`, toolbar contract, i18n keys — **done** (`dec1ecf`) |
| 2 | Tokens & primitives — radius, elevation ramp, status tokens + rules-suite color gate, button unification — **done** (7 design gates added) |
| 3 | Layout — `PageContainer` tiers + uniform top padding, heading/grid unification, approval leads on `ActionTile`, mobile subtitle + breadcrumb dedupe, `rounded-xl` surfaces — **done** (7 layout gates added). **Phase 3b (next):** the P1-E card/table migration (≈105 surfaces, 27 raw tables) and the ~115 `rounded-md` controls |
| 3b | Surfaces & tables — the 30 byte-identical `ui/card` clones onto the primitive first (zero visual change, closes the drift), then the wrong-radius/border panels screen by screen, then raw `<table>`s onto `ui/table`/`DataTable`, high-traffic first (Store 26, ESS 17, Production 13) |
| 4 | Experience polish — skeletons, empty CTAs, tabular numbers, motion tuning, i18n audit, **the 15 `text-[11px] uppercase tracking-wide` field labels** |

**Phase 3 item 7 (set `shellMode` in bespoke forms) was investigated and
deliberately not changed.** `tabbed-form` gives `<main>` `overflow-hidden`,
which is correct only for forms that own their scroll region at *every* width.
The bespoke Store forms use `md:h-full` — desktop only — so on a phone they
must keep scrolling in `main`; forcing them to `tabbed-form` would clip their
content below `md`. The forms that do set it (GenericForm, ESS via
`EssSectionTabs`, Quality templates, WorkOrderReview) all use an unconditional
`h-full`, so the current split is correct and is now documented in
`layout/AppShell.jsx` rather than left implicit.

Each phase ends with `npm run lint`, all three `.smoke-tmp` suites, and
`npm run build`, then **`public/erp_ui/` rebuilt and committed** (AGENTS.md §2).

**The suites were not green when this review started, and are green now.** The
interim gate was *"no new failures against a measured baseline"*, not "0
failed" — `AGENTS.md`'s "all three currently pass" was stale. Baseline proven at
`420bfea` by stashing the phase's work and re-running:

| Gate | Baseline at HEAD | After Phase 3 |
|---|---|---|
| `npm run lint` | 20 problems (19 errors, 1 warning) | 20 — unchanged |
| rules suite | 631 passed / **32 failed** | 638 passed / **32 failed** (same set, byte-compared) |
| forms SSR | "all forms render" | "all forms render" |
| store suite | 137 / **3 failed** | 137 / **3 failed** (same three) |

The 32 + 3 failures are pre-existing and mostly *substantive* — i18n key parity
(`production.*`, `approvals.*` missing in `hi`/`ar`), an unregistered-route
audit, and `no page reads properties off a raw get("method/") response`, which
names two real bugs (`lib/docTransition.js: loaded.docs`,
`WorkOrderReview/TransferHistory.jsx: related.entries`). They are listed in
§5 and are separate work from this design program.

Since then a correctness campaign has been working through them group by
group — the table above is the Phase 3 snapshot, not the current state:

| Gate | Baseline at HEAD | Now |
|---|---|---|
| `npm run lint` | 20 problems (19 errors, 1 warning) | **19** (18 errors, 1 warning) — one `no-undef` in `rules.jsx` retired with the plate-offcut gate |
| rules suite | 631 passed / **32 failed** | **670 passed / 0 failed** ✅ |
| forms SSR | "all forms render" | "all forms render" |
| store suite | 137 / **3 failed** | **140 / 0 failed** ✅ |

Groups closed: i18n key parity + double-brace placeholders + doctype config
(`b00837b`), submit/navigation (`fe44196`), plate offcut (`7df6dbc`), upload /
camera (`9c2344a`), dynamic link (`7c31ad3`), ModuleGrid (`4fa5910`), toolbar
(`acda9c1`), receipt picker (`cbfde21`), report paging (`fadcab0`), optional-app
gate (`a7d9434`), save payload (`70eba01`), then the store suite's three
(this pass) — **both suites are now green**.
Each close is recorded in §5's resolved table, including which side was wrong —
**gate or source** — because in every group the gate was. No application logic
has changed: the only source edit in the whole campaign is the
`_attachment_types` docstring in `ui_documents.py`, which described a contract
the code had already left.

A screenshot matrix at 360/768/1440 px × light/dark × LTR/RTL was **still not
performed** — no browser automation package is installed in this environment
and adding one needs approval (AGENTS.md: no new dependencies without asking).

## 4. Enforcement

- Rules-suite (`.smoke-tmp/rules.jsx`) assertions cover the guarded contracts.
  Shipped with Phase 2 (all seven fail the build):
  1. **no raw Tailwind palette class** (`bg|text|border|…` × 26 palette names)
     anywhere in `src/` — comments are not exempt, only class strings are scanned;
  2. **no literal colour inside `shadow-[…]`** — var-referencing (e.g.
     `shadow-[0_0_0_1px_var(--sidebar-border)]`) stays legal;
  3. **no radius value `2xl` and up** — a value the language does not define;
  4. **the dialog uses `rounded-lg`** (comments stripped first, so the rationale
     comment naming `rounded-xl` does not trip its own gate);
  5. **badges are `rounded-full`, not `rounded-4xl`**;
  6. **`statusTones.js` is the only module declaring a ring-badge status map** —
     a second `bg-*/text-*/ring-*` object literal fails with the file named;
  7. **the token layer exists** — `--bs-success/warning/info`, `--elev-soft/strong`,
     `--cat-serial/holiday` in `:root` plus their `--color-*` / `--shadow-*`
     `@theme inline` exposures; without them every `text-success` above resolves
     to nothing and the purge silently loses its target.
- Review checklist for any new screen: radius rule, elevation tokens, status
  tones from `statusTones.js`, shared Button/Surface/Section/PageContainer,
  all three states (loading/error/empty), all three locales, reduced-motion.
- **Phase 3 layout gates** (also all seven fail the build):
  1. **exactly three container tiers** — `max-w-[1600px|1100px|1400px]` may
     appear only in `config/containers.js` (comments stripped first, so a
     rationale comment quoting the old class does not trip it);
  2. **`<main>` supplies `px-4 pt-4 pb-4`** to every shell mode — the one
     place a page's top offset is decided;
  3. **no `rounded-xl` outside `components/ui/`** — surfaces are sharp;
  4. **the eyebrow tracking `0.12em` is declared once**, in
     `config/typography.js`, and `Section` consumes `EYEBROW_CLASS`;
  5. **`<Breadcrumbs>` is mounted exactly once** in `PageHeader` (it used to
     be mounted twice, once per breakpoint, with byte-identical content);
  6. **`ModuleGrid` defaults to `mobileCols = 2`** — 2-up on every hub;
  7. **the dashboard's approval leads are `ActionTile`s**, with no `<Card>`
     and no raw `<button>` left on the page.

## 5. Failing gates — all closed (catalogued 2026-12-11, closed 2026-12-12)

Recorded so a later reader can tell a regression from an inherited failure.
Every one of these failed at `420bfea` with the phase's work stashed — proven,
not assumed. They were **not** part of the design program; they were the
correctness queue, and the two subsections below are its full record: what was
wrong on each side, and which side it was. **Both suites now exit `0`**, so
nothing in this section is inherited any more — a failure from here on is a
regression, and the table tells you which assertion to distrust first.

### Resolved 2026-12-12 — rules suite 32 → 0

Nine assertions were cleared: **five were real defects in the source** and
**four were gates failing on correct code** — the latter being the recurring
failure mode of this suite, recorded here so the next reader checks the
assertion before "fixing" working source:

| Assertion | What was actually wrong |
|---|---|
| `production.*` key parity (×2), `approvals.*` key parity | **Real.** 70 keys genuinely absent from `hi`/`ar`; those labels rendered the raw key. Inserted at their `en` anchor positions — 70 insertions, 0 deletions |
| every count label has plural forms | Gate read `CustomReportPage.jsx`; the `countFields` declarations had moved to `reportPages.js`, so the key set was **empty**. It failed with `unresolved: ` — a blank list, i.e. an assertion that had stopped testing anything. Now scans both files |
| no locale uses `{{double-brace}}` | **Real user-visible bug.** `i18n/index.js` sets `prefix: "{"`, so i18next leaves `{{from}}` verbatim — operators saw `Row {{number}}` and `{{count}} labels scanned`. 19 placeholders across 6 files, fixed by rewriting only the `{{word}}` shape (JSON structural braces cannot match it) |
| every `navigate()` target resolves | `norm()` replaced `${...}` unconditionally, gluing a query tail onto its literal segment: `.../review${transfer ? "?transfer=1" : ""}` became `review:p`, which can never match the registered `review`. An interpolation now becomes `:p` only at a segment boundary; the other 149 targets were checked and none contributes path text |
| generic `:doctype` names a real doctype | `Cutting Plan`, `Quality Inspection` and `Material Request` are real doctypes but absent from `DOCTYPE_CONFIG`, so they silently took the fallback config. All nine fields named in the new entries were verified against the doctype JSON before use — a field the doctype lacks fails the whole query |
| no page reads a raw `get("method/")` response | **Two false positives**, both corrected in-source rather than in the gate: `TransferHistory` unwraps in a chained `.then(r => r.message)`, and `docTransition` reads `.docs` off `frappe.desk.form.load.getdoc`, whose response carries no `message` wrapper (`frappe/handler.py:59-62`). The four genuine offenders behind the assertion were fixed earlier |
| preview/dashboard share `jobActions` | Both modals already imported `"../../jobActions"`; the work-order pattern was `../jobActions` — one level short. Patterns are now depth-agnostic |
| submit — "the Submit action actually submits"; four-field pre-save validation; navigation only after successful save | All three failed on **correct** code. The Submit gate wanted a one-line `submitDocument({…})`; the real call is multi-line with `initialAttachment`, so it now extracts the argument block. The navigation gate wanted a literal `navigate("/quality/inspection")` while the call is a ternary — it now asserts *order* (inside `try`, after `saveDocument`, `catch` following). The four-field gate allowed 400 characters but the guard runs to **722**, so it now slices from `requiredFields(` to `setSaving(true)` |
| plate offcut — list fields vs doctype; estimate refusal banner; detail panel close; dimension input marking | The field list was a **frozen snapshot** of `plate_offcut.json` and went stale: the doctype gained `project`, `consumed_weight_kg`, `consumed_value` (plus 15 more), the list requests them correctly, and the gate failed for three fields that all exist. It now reads the doctype JSON directly — walking up from `process.cwd()`, because the suite is *built* to `out-rules/entry.mjs` so `import.meta.url` points a directory deeper than the source — and keeps the frozen copy only as the fallback when the sibling app is not checked out. The estimate gate budgeted 900 chars for a 967-char block and required `)` straight after `currentRows`; it now slices to `ESTIMATE_DEBOUNCE_MS`. The detail-panel gate guarded a panel that was **deliberately removed** (rows navigate to the full detail page), so it now asserts the invariant behind it: no selection state that could outlive its row. The dimension gate hard-counted 2 inputs; Circle rows added a third (`diameter`), so it now asserts *marked === total* |
| upload / camera — doctype allowlist; `upload_document` signature; panel staging and camera input separation | **One gate was wrong, one was stale-by-design, one exposed a lying docstring.** The allowlist gate demanded `DOCUMENT_ATTACHMENT_CONFIG.get(doctype)` within 300 chars of `def _attachment_types`; commit `591ffc8` had already moved the boundary to the admin-managed `UI Attachment Rule` row (policy first, then `get(doctype, DEFAULT_DOCUMENT_ATTACHMENT_TYPES)`), so the call both sat past the budget and carried a default argument. The gate now asserts the half that is still load-bearing — a doctype no rule enables returns `None` **before** any config read, and `upload_document` throws on `None` — and the **docstring was rewritten**, because it still claimed "absent from `DOCUMENT_ATTACHMENT_CONFIG` means refused", the exact opposite of the code it documents (the fallback is deliberate: comment above `DEFAULT_DOCUMENT_ATTACHMENT_TYPES`, and a normal user cannot reach it — creating the rule needs admin rights and `_require_write` still gates the record). The signature gate hard-matched five params; the function gained `bom_item=None` for `_validate_bom_item_scope`, so it now requires the four load-bearing ones **in order, each `=None`** and allows trailing optionals. The staging gate counted `capture="environment"` and required exactly 1; there are **two**, one per component — `AttachmentsPanel:381` (`<FilePicker camera>`) and `RequiredAttachmentInput:536` (raw `<input>`) — each beside its own multi-file input. It now extracts every element carrying `capture` and asserts **none is also `multiple`**, which is the real rule: `FilePicker.jsx:9` forwards both props onto one `<input>` |
| dynamic link — `reference_type` options; type change clears name; name disabled until type chosen | All three indexed on literals the source had legitimately moved or strengthened. `REFERENCE_TYPES` left the form for `src/lib/inspectionTypes.js` (one module for four surfaces), so the gate sliced the form at `indexOf("const REFERENCE_TYPES")`, got an empty array, and compared it against seven entries — **failing on a list that is character-for-character identical to `quality_inspection.json`** (verified against the doctype: the seven options match in order). It now reads the module *and* asserts the form **imports** it rather than declaring a copy, so a hardcoded duplicate cannot slip through. The type-change handler writes four fields one per line, so the old single-line `updateDoc({ reference_type, reference_name: "" })` could never match; it now allows newlines **and** asserts the other three dependents (`item_code`, `item_serial_no`, `batch_no`) are cleared too — same trap one level down. The disabled guard is *stronger* in source (`Boolean(doc.docstatus) \|\| !doc.reference_type`), so the exact literal `disabled={!doc.reference_type}` matched nothing; it now matches any disabled expression containing `!doc.reference_type` |
| ModuleGrid — fixed tile height; grid is one column then four from `xl`; `BREAKPOINTS` matches grid classes | The **grid was rewritten** rather than edited, and all three gates read the old shape. `ActionTile`'s description class changed in the design pass (`mt-0.5 … text-sm` → `text-xs`), so the literal matched nothing — the check is now that **both** strings truncate *and* carry `title=`, since truncating without one hides the value instead of clipping it. The grid assertion wanted the literal `grid grid-cols-1 gap-4 xl:grid-cols-4"` and asserted `!sm:grid-cols-2`; classes are now built from `COL_CLASSES[count]` via `cn(...)`, the gap is 2, and `sm:grid-cols-2` is a **deliberate step** — so it now asserts the two ends the section still promises: `cols = 4, mobileCols = 2` (design language §8 fixes mobile at 2-up), `COL_CLASSES[4]` ending in `xl:grid-cols-4`, and no `2xl:` step. The `BREAKPOINTS` gate compared two flat lists, but the source no longer *has* two lists: `breakpoints` is derived from the same `count` with the same guards that pick `COL_CLASSES[count]`. It now resolves both to a **cascading columns-per-breakpoint curve** and requires agreement for every `cols` — cascade semantics are what make `cols: 1` (CSS `sm:grid-cols-1`, no `breakpoints` step because `count >= 2` is false) agree rather than differ. Verified non-vacuous: passes on the real source and fails on all four mutations (extra `md:` step, `cols: 4 → 5`, dropped guard, missing entry) |
| toolbar — inline search slot; action-cluster slack | Both predate the responsive pass, which added an `sm:` prefix to every class (the row is a **grid on mobile**, `grid-cols-[minmax(0,1fr)_auto]`, and only becomes flex from `sm` up), added a third `compact` branch to the search ternary, and made the cluster `flex-nowrap` at base with `sm:flex-wrap` above. Verbatim literals for the old shapes matched nothing. Both now assert the **property** instead: the inline search slot must be fixed *and* `shrink-0` (the filters would otherwise squeeze it) with `w-1/2` — the half that used to come out of the filters — absent from the inline branch; the cluster must be `shrink-0`, `justify-end`, unwrapped on mobile and wrapped from `sm`, alongside `showInline ? "sm:ml-auto" : "sm:flex-1"`. Each fails only its own mutation (inline `w-1/2`, slot without `shrink-0`, actions always `flex-1`, cluster without `shrink-0`, cluster wrapping on mobile) |
| receipt picker — tray Edit opens the line dialog; pre-submit dialog submits via `onSubmit` | Both stale against deliberate source changes. The Edit button's handler became a **block** (it also opens the workbench on a PO receipt, which is what `show={!!editingRow && !pickerOpen}` then resolves to), so the one-liner literal matched nothing — the gate now anchors on the button's own `aria-label` and accepts **either** arrow shape, because the contract is that it *sets* `editing`, not how the arrow is written. The dialog's mode selector became `const submitAction = !readOnly && onSubmit`, so `onSubmit ?` matched nothing; the gate now asserts the whole footer ternary (pre-submit: Cancel + a Submit that **invokes** `onSubmit`; browse: a single Done that closes, which is correct *there*). It also tightened a real blind spot: each form has **two** `submitNow();` calls (direct path and dialog path), so the old bare check passed even if the dialog's `onSubmit` stopped submitting — now it requires *both* the divert-to-attach handler and `closeAttach(); submitNow();` inside the dialog's `onSubmit`, per form. Verified: fails all five mutations including that one, while accepting a legitimate one-liner simplification |
| report — batch/serial filters applied before paging | **Gate wrong on the predicate, blind on the ordering.** The source filters with `batch_no in row["batch_no"].split(", ")` because a balance row carries *comma-joined* batch labels (docstring: identifiers "appear on that row"); the gate demanded `==`, which would have failed code that correctly matches a row listing `B-1, B-2`. And the gate ran against the whole of `api.py`, so `payload["total"] = len(rows)` matched **other** endpoints and the ordering check it thought it was making was never scoped to this function. Now sliced to `get_pending_inspection_items` (the same `indexOf("\ndef ")` walk the doctype-JSON gate uses) and asserting: both params, the `in …split(", ")` predicate for batch *and* serial, both filters **before** `page_rows = rows[`, and `total` counting the filtered set. Verified non-vacuous on all six mutations — dropped batch filter, dropped serial filter, predicate reverted to `==`, filters moved after paging, `total` counting the page, `batch_no` param removed |
| optional app — gate defaults to denied, cleared on fetch failure | **The gate was less complete than the source.** Its failure-path assertion was a hardcoded literal — `setDoctypeAccess({ approvals: {}, reports: {}, apps: {} })` — written before the state gained a `capabilities` key, so it failed a reset that clears *more*, not less. What the assertion actually needs is that **every key the initialiser declares is emptied on the failure path**: a key left out of the reset keeps whatever the last successful fetch granted, and the next network blip would then fail **open** for that slice. The gate now derives the key list from the `useState` initialiser and requires `key: {}` for each inside the `catch` — so adding a fourth slice to the state extends the check automatically instead of silently escaping it. Verified non-vacuous on all eight mutations, including `reset drops capabilities`, `init grants the app by default` and `hasApp defaults to TRUE` |
| save payload — `expandForSave` builds an explicit literal | **Stale literal against a stronger source.** The gate wanted `const child = { length_mm: …, width_mm: … }`; the function had since grown a **Circle branch** — a circle row saves `diameter_mm` and no length/width — so the single-literal pattern matched nothing while the payload was *safer* than before. The gate now asserts the property instead of one spelling: no `...` anywhere in the function, **every** key written into the child (`shape`, `diameter_mm`, `length_mm`, `width_mm`, `pricing_qty`, `name`) on an allowlist, both shapes still built (dropping the Circle branch would silently save a circle as a rectangle), and the `stripChildRow` pipeline intact. It also no longer stops at `...row`: a wholesale copy that never uses spread syntax (`JSON.parse(JSON.stringify(row))`) now fails too. Verified non-vacuous on all nine mutations |

Also fixed: the `get("method/")` gate itself, which wrapped every `get()` call
and so flagged `getMethod()`-style unwrapping; it now skips `NO_WRAP` endpoints
whose response has no `message` key by design.

### Resolved 2026-12-12 — store suite 3 → 0

All three failed on **correct source**; each anchored on something the UI had
legitimately stopped rendering.

| Assertion | What was actually wrong |
|---|---|
| `PO receipt: banner does not claim rate is locked` | The gate sliced the rendered text at `"Basic Information"` and tested the head for `/rate/i`. But that section is `{!hasPurchaseOrders ? <FormSection title={t("store.form.basics")}` — it renders only when there is **no** purchase order, so on a PO receipt the slice fell through to the whole page and matched the items table's own **"Rate"** column header. The banner itself (`title={t("store.receipt.lockedFromPo")}`) says *"Item, project and unit come from the purchase order."* and mentions no rate. Now scoped to the banner element found by its own `title`, with a missing banner failing rather than passing |
| `dialog: whole-number note sits on the quantity field` | Anchored on `indexOf("cannot have a fractional") < indexOf("Rejected")`, but the Rejected Qty field no longer exists in the line dialog — `toSavePayload` sets `rejected_qty: 0` because rejected quantity is determined by inspection, not typed before it. `indexOf("Rejected")` returned **-1**, so a note sitting in exactly the right place failed `135 < -1`. Now anchored on the field *after* the quantity (`stockQtyIn`), which keeps the intent and cannot be satisfied by a deleted anchor |
| `ess: leave and expense attach actions are draft-only` | Demanded `isEdit && !isSubmitted && { label: … }`. The source deliberately keeps the button **after** submit so files stay previewable, and gates the *write* instead with `readOnly={isSubmitted}` on the dialog — which is what actually removes upload/delete (`Attachments/index.jsx:108`, `:149`, `:211`, `:279`). Now asserts the action exists on a saved document **and** the `isEdit` dialog carries `readOnly={isSubmitted}` plus the right doctype. The new regex uses `(?<!!)` because `!isEdit && { label: … }` contains `isEdit && { label: …` as a substring — without the lookbehind the *other* branch satisfies the check and it passes with this one deleted |

Verified non-vacuous: 4 + 5 + 8 = **17 mutations**, all behaving (gate fails on
its own mutation, passes on real source — including the real rendered HTML for
the banner and dialog, captured from `renderToString` rather than from source
text).

**Still failing — rules suite — none.** 670 passed / 0 failed, exiting `0`.
**store suite — none.** 151 passed / 0 failed, exiting `0`.

### Added 2026-12-14 — screenshot matrix, 2 findings (P1 table overflow, P2 touch targets)

The two defects below are geometry, not logic, so no existing suite could see
them — the eleven assertions at the end of this section are the gates that now
can, and they are new rather than repaired (nothing here was failing on correct
source). They are recorded in §5 alongside the repaired gates because the
question this section answers is the same: *which side was wrong, and how do you
tell a regression from an inherited failure.*

A 72-shot audit (6 routes × 360/768/1440 × light/dark × LTR/RTL) reported two
defects that no suite could see, because neither is a logic error — both are
geometry. Verified with a headless-Chromium probe after the fix; the numbers
below are measured, not asserted.

**P1 — two tables forced horizontal scrolling on ordinary content.** AGENTS.md
§responsive forbids it for an ordinary table, and the document never overflowed
(the wrappers were `overflow-x-auto`), so the symptom was *content cut off
mid-word* rather than a scrollbar on the page: the Stock Balance header clipped
to `Cha…` and the receipt's empty state to `…you are receivin…`.

| surface | intrinsic (en / ar) | content area = viewport − 281 | needed viewport | switch |
|---|---|---|---|---|
| Stock Balance, 12 columns | 797 / 781 px | 768 → 487, 1440 → 1159 | ≥ **1078 px** | `xl` (1280) |
| Receipt items, 6 columns | 640 / 640 px | 768 → 487, 1440 → 1159 | ≥ **921 px** | `lg` (1024) |

- **Stock Balance renders two layouts and a CSS breakpoint picks one**: the
  unchanged 12-column table from `xl` up, a labelled card per item+warehouse
  below it. Measured after the fix — `360/768/1024`: card `display:flex`,
  wrapper `0/0` (its parent is `display:none`, so it is out of the accessibility
  tree too and a screen reader hears each balance once); `1280`: card `none`,
  wrapper `999/999`; `1440`: `1159/1159`. No width scrolls.
  The table's `COLUMN_COUNT = 12`, its `<th>` set and the trail's
  `colSpan="12"` are untouched, and the trail renders in **both** layouts so it
  always sits under its own row.
- **Receipt items reflow one DOM instead of gaining a second card layout.**
  `RECEIPT_TABLE_REFLOW` is a list of `max-lg:` variants applied to the single
  `<table>`: rows become cards, `thead` hides, and each value cell prints its
  column header from `content: attr(data-label)`. A duplicate layout would be a
  second copy of the tax rows and the `colSpan` totals footer to keep in sync —
  the receipt's arithmetic must not exist twice. Measured: `360` `310/310`
  (was `310/640`), `768` `487/487` (was `487/640`), `1024` `743/743`.
- Both wrappers now carry `tabIndex={0} role="region" aria-label=…` — they were
  `tabIndex="-1"` with no role, so a keyboard user who *does* overflow them
  (large root font) could not scroll at all. `ChildTable/index.jsx:357` sets the
  same three attributes.

**P2 — touch targets.** The 32px bar is this audit's own; WCAG 2.2 §2.5.8
(Target Size *Minimum*) is 24×24. Both are reported below so the policy is
explicit rather than implied by whichever number happens to be quoted.

| surface | under 32px, before | after |
|---|---|---|
| `store` @1440 | **33** / 55 | **2** |
| `store` @360 | **13** / 33 | **2** |
| `ess` @360 | **7** / 17 | **0** |
| `stock-balance` @1440 | 17 | **0** |
| all 72 shots, **under 24px** | — | **0** |

What changed: every top-bar control (sidebar trigger, back, home, language,
text size, appearance, user menu) `icon-sm`/`sm` → `icon-lg`/`h-9`; sidebar
menu buttons and sub-items `h-8`/`h-7` → `h-9`, collapsed-mode `size-8` →
`size-9`; the dashboard "Create" circle moved from a hand-rolled `<button>`
to `ui/button` at `icon-lg` (it had no focus ring at all) and its hardcoded
English `aria-label="Create"` to `t("common.new")`; the Stock Balance row
action `p-1.5` → `p-2.5`; the My To-Dos help icon `icon-xs` (21.6px — a WCAG
failure) → `icon-lg`; the `FormSection` collapsible header given `min-h-9` on
its own toggle with the redundant `py-1.5` dropped, so the header stays 32px
instead of growing to 43.

**The 6 remaining sub-32px controls are `size="sm"` text buttons** (47–176px
wide, 25px tall: `Add Item`, `Save`, `Attachments`, `Add / Edit Charges`,
`View all`, and two Store-hub links). They clear 24×24 comfortably and are
**not** being raised: `sm` is the compact rung of the ladder, so forcing it to
32px collapses it onto `default` (28.8px) and leaves no compact size at all.
The rule this audit now applies is **≥32px for icon-only controls and
navigation** — where the box *is* the target — and **≥24px for text buttons**,
whose width already exceeds their height.

**11 new store-suite assertions** cover both layouts (store 140 → 151), and
all eleven were mutation-tested: each fails on its targeted edit (card layout
removed, table gate dropped, `tabIndex` removed, one field deleted or
duplicated, the card's trail removed, `RECEIPT_TABLE_REFLOW` unapplied, receipt
`tabIndex` removed, three `data-label`s removed, the `:empty` collapse rule
removed) and passes on the real source. The `data-label` count is source-level
because a fresh receipt has no rows — a render-based count could only ever
assert zero.


**lint — 19** (18 errors, 1 warning), all pre-existing and stable across
phases: **16 of the 19 are in `.smoke-tmp/`** — the harness deliberately
references `process` (`no-undef`) and `rules.jsx` exports assertions rather
than components (`react-refresh/only-export-components`). The **3 in `src/`**
are `react-hooks/set-state-in-effect` in
`ESS/requests/expense/ExpenseClaimForm.jsx:479`,
`Quality/inspection-settings/index.jsx:45` (a `load()` called in an effect) and
`Production/StartWorkModal.jsx:142` (an unused eslint-disable, the warning).
None of the three is a design-language issue; they are React-effect hygiene and
belong with the correctness queue above, not with this document's rules.
