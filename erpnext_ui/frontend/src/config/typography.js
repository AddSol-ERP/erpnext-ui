/**
 * The one eyebrow style (design language §7, docs/UI_DESIGN_REVIEW.md).
 *
 * Uppercase, tracked, muted, extra-small: a label that reads as metadata
 * rather than as a heading, which is why it is deliberately NOT the same
 * weight/colour as the content it introduces.
 *
 * It lives here rather than in components/Section.jsx because a component file
 * may only export components (react-refresh/only-export-components) and some
 * call sites cannot wrap their heading in `<Section>` at all — MyTodos' `h3`
 * sits inside a flex header row, where Section's wrapper div would break the
 * alignment. Those sites import this constant instead of re-typing the class,
 * which is what keeps it a single style rather than a second variant.
 */
export const EYEBROW_CLASS =
  "text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground";
