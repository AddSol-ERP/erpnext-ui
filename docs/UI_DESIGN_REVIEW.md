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
| P1-A | Radius incoherence: surfaces sharp, `Button rounded-lg`, `Badge rounded-4xl`, `DialogContent rounded-xl` — **fixed in Phase 2** for the primitives (`Badge` → `rounded-full`, `DialogContent` → `rounded-lg`, attendance legend/calendar chips → `rounded-full`). **Deferred to Phase 3:** 16 `rounded-xl` *surfaces* (cards/panels that should be sharp) and ~115 `rounded-md` *controls* (migrating them all to `rounded-lg` in one pass, since a mixed `rounded-md`/`rounded-lg` control row is worse than a consistent `rounded-md`) | `ui/dialog.jsx`, `ui/badge.jsx`, `pages/Reports/attendance/*`; deferred: `grep -rn 'rounded-xl' src` |
| P1-B | Dark mode = 4 undocumented elevations (body `#0a0f1a`, sidebar `#0b1220`, chrome `#111827`, card `#151b2b`); literal shadow sprinkles — **Phase 2** introduced the `--elev-hairline/soft/strong/up/lift/focus` ramp (light + dark) exposed as `shadow-*` utilities and replaced every literal shadow; the 4 dark surface hexes remain documented-but-unified for Phase 3 | `index.css` EFFECTS block; `ui/sidebar.jsx:497` (var-based, allowed) |
| P1-C | Status→color maps re-declared in ≥6 places; raw palette bypasses theming — **Phase 2**: `statusTones.js` is now the single map (ring shape + `STATUS_BADGE_OUTLINE` + `STATUS_DOT`), `Approval`/`DemoList`/`OvertimeLogs`/`ProjectHealthIndicators` consume it, and **zero raw palette classes remain in `src/`** (gated) | `components/List/statusTones.js`; gated by `.smoke-tmp/rules.jsx` |
| P1-D | 3 button systems; 81 raw `<button>`s; `mapVariant` hardcodes `bg-emerald-600` — **Phase 2** tokenized it (`ui/button` `success` variant, `mapVariant` returns `{variant:"success"}`). The 81 raw `<button>`s remain for a follow-up commit (shared components first: `Pagination`, `PageToolbar`, `GenericForm` stepper) | `index.css:526-652`; `src/**`; `lib/mapVariant.js` |
| P1-E | ~39 hand-rolled cards (padding varies `p-2`…`p-4`); 29 raw `<table>`s vs 9 `ui/table` imports | e.g. `FormSection.jsx:51`, `StockEntry.jsx:64+`, `pages/Store/indents/index.jsx:235`, `Purchase/QuotationComparison/index.jsx:168` |
| P1-F | 3 container-width families + per-page ad-hoc top padding | `DashboardShell.jsx:8`, `GenericForm/index.jsx:1672`, `Quality/inspection-settings/index.jsx:116` |
| P1-G | 3 heading styles; grids use `sm/lg/xl` vs `md` vs mixed; mobile tiles 2-up only on Home | `components/Section.jsx`; `pages/Dashboard/index.jsx:189,212`; `MyTodos.jsx:38`; `ModuleGrid.jsx:5-10`; `StatRow.jsx:4` |
| P1-H | Subtitle hidden below `md`; breadcrumbs rendered twice | `components/PageHeader/index.jsx:132,135-140` |
| P1-I | Home dashboard hand-rolls approvals cards duplicating `ActionTile` with hardcoded `amber-500` | `pages/Dashboard/index.jsx:144-182` |

### P2 — experience upgrades

| # | Item |
|---|---|
| P2-1 | One loading language: skeletons by default; spinners only in-button; busy/disabled on all async buttons (double-submit protection) |
| P2-2 | Empty states with a CTA — `GenericList` passes no `emptyAction` |
| P2-3 | `tabular-nums` for all quantities/amounts/dates; single field-label vocabulary |
| P2-4 | Mobile header: show subtitle as a truncated second line instead of hiding it |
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
| 3 | Layout & surfaces — `PageContainer` tiers, heading/grid unification, card/table migration, mobile header; **also absorbs the deferred radius work** (16 `rounded-xl` surfaces, ~115 `rounded-md` controls) |
| 4 | Experience polish — skeletons, empty CTAs, tabular numbers, motion tuning, i18n audit |

Each phase ends with: all three `.smoke-tmp` suites green, `npm run lint`,
`npm run build`, and **`public/erp_ui/` rebuilt and committed** (AGENTS.md §2),
plus a screenshot matrix at 360/768/1440 px × light/dark × LTR/RTL.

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
