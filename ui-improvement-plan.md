# UI/UX Improvement Program — `erpnext_ui`

**Status:** Plan — awaiting step-by-step implementation approval
**Scope:** Frontend (`erpnext_ui/frontend/`), documentation in repo
**Date:** 2026-12-10

---

## 1. Goal

Take an already solid ERP front-end (Tailwind v4 + shadcn/radix + CSS-variable
token system, single app shell, shared form/list engine) from "many hands" to a
**world-class, consistent product UI** — the standard set by Linear, Stripe,
Vercel, Supabase — without changing business logic.

The app's bones are good. What holds it back is **drift**: three button
systems, three card treatments, three heading styles, ~1,600 lines of dead
CSS, hardcoded palette colors bypassing theming, and inconsistent
loading/empty/error states.

## 2. Design language (target state — the rules everything must obey)

1. **Radius:** surfaces/tables/sections sharp (`rounded-none` — the existing
   "Modulix" intent), controls `rounded-lg`, badges pill. Dialogs must match
   the control radius, not be softer than the chrome behind them.
2. **Elevation:** one documented 4-step ramp in both themes —
   canvas → surface → surface-raised → overlay. `--chrome`, `--sidebar`,
   `--card` all derive from it. No literal `shadow-[…]` sprinkles; use
   `--shadow-soft` / `--shadow-strong`.
3. **Status colors:** single source of truth = `List/statusTones.js`, fed by
   `--bs-success/warning/danger/info` tokens. Zero raw Tailwind palette
   classes (`amber-*`, `emerald-*`, `red-600`, `slate-*`, `sky-*`) — they
   bypass the user's brand-color theming.
4. **Buttons:** shadcn `ui/button` only. Legacy `.btn-*` CSS is deleted;
   `lib/mapVariant.js` stays as the call-site bridge but maps to tokenized
   variants (success variant must not hardcode `bg-emerald-600`).
5. **Cards/tables:** one `Surface`/panel primitive (2–3 padding sizes) and
   `ui/table` / `List/DataTable` for all tabular data.
6. **Layout tiers:** exactly three container widths — list/dashboard
   (`max-w-[1600px]`), form (`max-w-[1100px]`), reading (`max-w-5xl`) — via a
   single `PageContainer variant="list|form|read"`. Uniform top padding.
7. **Section headings:** one eyebrow style (uppercase, `text-xs
   font-semibold tracking-[0.12em] text-muted-foreground`) via the existing
   `Section` component; no hand-rolled variants.
8. **Grids:** unified breakpoints; mobile tile density **2-up on every hub**.
9. **States:** skeleton = default loading; every list *and* form has
   loading / error+Retry / empty-with-CTA; every async button has busy/disabled.
10. **Motion:** hover = shadow/border-color change (no translate on cards);
    global `prefers-reduced-motion` guard.

---

## 3. Findings inventory (with locations)

### P0 — correctness/polish defects
| # | Finding | Location |
|---|---|---|
| P0-1 | Placeholder `<title>erp-ui</title>`; no `theme-color`, no description, default favicon | `frontend/index.html` |
| P0-2 | No `prefers-reduced-motion` anywhere despite heavy transitions/hover-lifts | `src/index.css` (2,154 lines) |
| P0-3 | Dead weight: `bootstrap` + `bootstrap-icons` deps (never imported), `src/App.css` (unimported boilerplate), `ui/field.jsx` (247 lines, 0 imports), `ui/pagination.jsx` (0 imports) | `package.json`, `src/App.css`, `src/components/ui/` |
| P0-4 | ~1,600 lines dead legacy CSS incl. stray `background:#111827` on `.form-control` | `src/index.css:378–1976`, `:1019–1024` |
| P0-5 | Form load failure ⇒ blank body, toast only, no Retry (lists already have parity) | `components/GenericForm/index.jsx:1025-1030` vs `ListLayout.jsx:123-133` |
| P0-6 | ESS `toastOnly` makes field errors `sr-only` — dismissed toast leaves red border, no message | `FormField/index.jsx:49` via `components/EssSectionTabs.jsx:29` |
| P0-7 | Production hub renders actions inline, breaking the `setHeader` bottom-toolbar contract | `pages/Production/index.jsx:69-80` |
| P0-8 | Hardcoded English in shared components (bypasses 3-language contract) | `ui/dialog.jsx:81,121`; `GenericList:628,746-749`; `FormStepper:27,93`; `ChildTable:35` |

### P1 — design-system consolidation
| # | Finding | Location |
|---|---|---|
| P1-A | Radius incoherence: surfaces sharp, `Button rounded-lg`, `Badge rounded-4xl`, `DialogContent rounded-xl` | `ui/dialog.jsx:66`, `ui/button.jsx`, `FormSection.jsx:6-7` |
| P1-B | Dark mode = 4 undocumented elevations (body `#0a0f1a`, sidebar `#0b1220`, chrome `#111827`, card `#151b2b`); literal shadows | `index.css:1469-1598`; `DataTable.jsx:44`; `ChildTable:355`; `PageToolbar.jsx:112` |
| P1-C | Status→color maps re-declared ≥6×; raw palette bypasses theming | `GenericList:56-79`; `Approval:75-77`; `OvertimeLogs:31`; `AttendanceCalendar/Grid/Legend`; `Production/actions.js:157-167`; `mapVariant.js:10` |
| P1-D | 3 button systems; **81 raw `<button>`s**; `mapVariant` hardcodes `bg-emerald-600` | `index.css:526-652`; `src/**`; `lib/mapVariant.js:5-24` |
| P1-E | ~39 hand-rolled cards (padding varies `p-2`…`p-4`); 29 raw `<table>`s vs 9 `ui/table` imports | `FormSection.jsx:51`, `StockEntry.jsx:64+`, `Store/indents:235`, `QuotationComparison:168`, … |
| P1-F | 3 container-width families + per-page ad-hoc top padding | `DashboardShell.jsx:8` (1600), `GenericForm:1672` (1100), `Quality/inspection-settings:116` (5xl) |
| P1-G | 3 heading styles (Section vs 2 eyebrow trackings); grids use `sm/lg/xl` vs `md` vs mixed; mobile tiles 2-up only on home | `components/Section.jsx`; `Dashboard/index.jsx:189,212`; `MyTodos:38`; `ModuleGrid.jsx:5-10`; `StatRow.jsx:4` |
| P1-H | Subtitle hidden below `md`; breadcrumbs rendered twice | `PageHeader/index.jsx:132,135-140` |
| P1-I | Home dashboard hand-rolls approvals cards duplicating `ActionTile` with hardcoded `amber-500` | `pages/Dashboard/index.jsx:144-182` |

### P2 — experience upgrades
| # | Item |
|---|---|
| P2-1 | One loading language: skeletons everywhere; spinners only in-button; add busy/disabled to ad-hoc buttons (double-submit protection) |
| P2-2 | Empty states with CTA — `GenericList` passes no `emptyAction` (`GenericList:822-823`) |
| P2-3 | Typography: `tabular-nums` for all quantities/amounts/dates; single label vocabulary (falls out of P0-3) |
| P2-4 | Mobile header: show subtitle as truncated second line instead of hiding |
| P2-5 | List hover/focus polish; number column alignment rules |
| P2-6 | Replace card hover `translate-y` with shadow/border transitions |
| P2-7 | i18n gaps (same list as P0-8, plus any found during migration) |
| P2-8 | (Stretch, separate project) ⌘K global command palette using `#list-header-search` slots |

---

## 4. Implementation phases

> **Repo rules that apply to every phase** (AGENTS.md / MEMORY.md):
> - Any change to `lib/stockBalance.js`, `lib/docTransition.js`,
>   `lib/leaveApproval.js`, `lib/profileFlags.js`, `LinkField/searchTerm.js`,
>   `config/storePurposes.js`, `lib/receiptConversion.js`, `lib/qualityResponse.js`,
>   `lib/inspectionProgress.js`, `lib/inspectionPaper.js`, `lib/inspectionTypes.js`,
>   `lib/inspectionDraft.js`, `lib/qualityParameterGroup.js` ⇒ add a case to
>   `.smoke-tmp/rules.jsx`. `lib/mapVariant.js` changes ⇒ consider a case too
>   (status/button token contract).
> - **`npm run build` and commit `erpnext_ui/public/erp_ui/`** after every
>   frontend change (§2 build-artifact rule).
> - All three i18n locales (`en`, `hi`, `ar`) get every new key.
> - No new dependencies without asking.
> - Run all three `.smoke-tmp` suites; `git checkout --` the committed
>   artifacts afterwards; delete untracked `out-store/`.
> - Lint: `npm run lint`, `pre-commit run --all-files`.

### Phase 0 — Documentation (this step)
- [ ] Land this plan (written to `/root/.opencode/plan/ui-improvement-plan.md`).
- [ ] Create repo doc `docs/UI_DESIGN_REVIEW.md` containing §2 (design
      language) + §3 (findings inventory) so the standard is enforceable
      in-repo, and link it from `AGENTS.md` §4 (Conventions).
- [ ] Add a short "UI consistency checklist" section to `AGENTS.md`
      (radius/elevation/status/buttons/containers/states rules).

### Phase 1 — P0 quick wins (low risk, mostly deletions)
1. `index.html`: title "Addsol UI", `theme-color` meta (light+dark, set via
   existing `utils/theme.js`), description, favicon check.
2. `index.css`: global `@media (prefers-reduced-motion: reduce)` disabling
   animations/transitions.
3. Delete dead weight: `bootstrap`, `bootstrap-icons` from `package.json`;
   `src/App.css`; `src/components/ui/field.jsx` + `ui/pagination.jsx` —
   verify `ui/label` is still needed by live code first (it may only serve
   `field.jsx` → delete together).
4. Delete legacy CSS `index.css:378–1976` (`.btn*`, `.form-*`, `.list-*`,
   `.page-title*`, `.card*`, `.app-footer-*`…) — grep `src/` for every class
   before deleting each block; keep anything still referenced.
5. Form load failure: render the same error+Retry panel as `ListLayout`
   (`GenericForm/index.jsx:1025-1030` + null-meta branch `:1473-1474`).
6. ESS `toastOnly`: keep the toast but also surface the error visibly
   (inline error text or persistent alert above the section) —
   `EssSectionTabs.jsx:29`, `FormField/index.jsx:49`.
7. Production hub: move inline action row into `setHeader({actions})`
   (`pages/Production/index.jsx:69-80`).
8. i18n: add keys for hardcoded strings in `ui/dialog.jsx`, `GenericList`,
   `FormStepper`, `ChildTable` (en/hi/ar).

**Verify:** 3 smoke suites green, `npm run lint`, `npm run build`, commit
`public/erp_ui/`, manual pass at 360/768/1440 px, light+dark, LTR+RTL.

### Phase 2 — Tokens & primitives (P1 A–D)
1. **Radius rule** (§2.1): adjust `DialogContent` (and any other soft
   surface) to the control radius; document in the repo doc.
2. **Elevation ramp** (§2.2): define `--elev-0..3` per theme in `index.css`;
   re-point `--chrome`, `--sidebar`, `--card`, `--bs-card-bg`; replace literal
   shadows in `DataTable.jsx:44`, `ChildTable:355`, `PageToolbar.jsx:112`.
3. **Status tokens** (§2.3): extend `List/statusTones.js` as the single map;
   migrate the 6+ duplicate declarations (§3 P1-C locations) to import it;
   add rules-suite case asserting no duplicate `STATUS_COLORS` shapes remain
   (pattern scan like the existing key-leak assertions).
4. **Raw-palette purge:** replace `amber/emerald/red/slate/sky/green-*`
   classes in JSX with tone utilities backed by tokens
   (`text-warning`, `bg-success/15` style — add to `@theme inline`).
   Add a **rules-suite gate** scanning `src/` for raw palette classes and
   failing the build on new ones.
5. **Buttons** (§2.4): add `success` (and `warning` if needed) variant to
   `ui/button.jsx`; repoint `mapVariant.js:10` at it; migrate the 81 raw
   `<button>`s opportunistically — start with shared components
   (`Pagination:46-53`, `PageToolbar:47-59`, `GenericForm` stepper
   `:1577-1600`), then pages file-by-file in follow-up commits.

**Verify:** suites + lint + build + commit artifacts; **screenshot pass**
(light/dark, LTR/RTL, 360/768/1440) before/after for visual diff.

### Phase 3 — Layout & surface consistency (P1 E–I)
1. `PageContainer variant="list|form|read"` with uniform top padding;
   migrate the three width families (locations in §3 P1-F).
2. Unify section headings on `Section` (eyebrow style); delete the two
   hand-rolled variants in `Dashboard/index.jsx` + `MyTodos.jsx`.
3. Unify grid breakpoints; `ModuleGrid` default `mobileCols={2}` so all hubs
   match home (`ModuleGrid.jsx:15`, `Dashboard/index.jsx:216`).
4. Home dashboard approvals cards → reuse `ActionTile` (remove hardcoded
   `amber-500`, use token).
5. Migrate hand-rolled cards → `Surface`/`ui/card` and raw tables →
   `ui/table`/`DataTable`, starting with high-traffic screens (Store,
   Production, ESS, Purchase). Padding via token sizes.
6. `PageHeader`: show subtitle on mobile as truncated second line; dedupe
   breadcrumb DOM (`PageHeader/index.jsx:132,135-140`).
7. Set `shellMode` consistently in bespoke forms (`material-request/form`,
   `delivery/form`, `InspectionForm`, ESS forms).

**Verify:** as Phase 2 + focus on responsive screenshots and RTL; confirm no
route/query regressions (rules suite route audit).

### Phase 4 — Experience polish (P2, prioritized with the team)
1. Skeleton loading everywhere; retire bare `<p>Loading…</p>` spots;
   busy/disabled on all async buttons.
2. `GenericList` empty state gains an `emptyAction` CTA (New record).
3. `tabular-nums` pass over numeric cells/badges; right-align numeric columns.
4. Card hover: shadow/border only (drop `translate-y`) — `ActionTile:27`,
   `StatCard`, `Dashboard/index.jsx:146,175`.
5. Verify i18n key parity after all migrations (en/hi/ar structure audit).
6. (Stretch, separate approval) ⌘K command palette.

**Verify:** suites + lint + build + artifacts commit; manual state audit
(loading/error/empty/busy) per screen family.

---

## 5. Testing & verification strategy

| Gate | Command / action |
|---|---|
| Rules suite | `SSR_ENTRY=.smoke-tmp/rules.jsx …` → expect pass count ≥ current |
| Forms SSR suite | `.smoke-tmp` default build → "all forms render" |
| Store suite | `SSR_MODAL_STUB=1 … storecheck.jsx` → 108+ pass |
| Lint | `npm run lint`; `pre-commit run --all-files` |
| Build | `npm run build` (writes `public/erp_ui/`, **commit it**) |
| Artifact hygiene | `git checkout -- frontend/.smoke-tmp/`; delete `out-store/` |
| Visual | Screenshot matrix: 360/768/1440 × light/dark × LTR/RTL on home, a list, a form, a dialog, a report |
| i18n | Key-parity check across `en/hi/ar` for every added key |

Browser-based visual verification was **not** possible during this review;
Phase 2+ must include the screenshot matrix.

## 6. Risks & mitigations

- **Dead-CSS deletion removing something live** → grep every class before
  deleting each block; smoke suites catch render breaks; do deletions in
  separate commits from visual changes.
- **Token purge touching many files** → mechanical, one commit per color
  family; the new rules-suite color gate prevents backsliding.
- **Visual regressions** → screenshot matrix before/after each phase.
- **Brand-color theming** → after Phase 2, verify Theme panel color change
  propagates everywhere (it currently doesn't — hardcoded palette bypasses it).

## 7. Suggested execution order (step by step, as requested)

1. Phase 0 (docs) → 2. Phase 1 → 3. Phase 2 → 4. Phase 3 → 5. Phase 4

Each phase = one or more reviewable commits with its verification run;
pause for user review at the end of each phase.
