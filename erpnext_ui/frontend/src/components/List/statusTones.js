/** Shared status → tone classes for list/detail badges. */
export const STATUS_BADGE = {
  open: "bg-muted text-muted-foreground ring-border",
  pending: "bg-warning/15 text-warning ring-warning/30",
  complete:
    "bg-success/15 text-success ring-success/30",
  danger: "bg-destructive/15 text-destructive ring-destructive/30",
  info: "bg-info/15 text-info ring-info/30",
  warning:
    "bg-warning/15 text-warning ring-warning/30",
};

export function statusBadgeClass(tone = "open") {
  return STATUS_BADGE[tone] || STATUS_BADGE.open;
}

/**
 * Outline shape of the same map: border + tint instead of ring + tint.
 *
 * A ring reads too heavy on a dense table row, so this is a second SHAPE,
 * never a second colour map — every hue below is the same token the ring
 * shape uses, which is what stops a module re-declaring its own palette.
 */
export const STATUS_BADGE_OUTLINE = {
  open: "border-border bg-muted/50 text-muted-foreground",
  pending: "border-warning/40 bg-warning/10 text-warning",
  complete: "border-success/40 bg-success/10 text-success",
  danger: "border-destructive/40 bg-destructive/10 text-destructive",
  info: "border-info/40 bg-info/10 text-info",
  warning: "border-warning/40 bg-warning/10 text-warning",
};

export function statusBadgeOutlineClass(tone = "open") {
  return STATUS_BADGE_OUTLINE[tone] || STATUS_BADGE_OUTLINE.open;
}

/** Solid status dot (project-health indicators): no ring, no label. */
export const STATUS_DOT = {
  open: "bg-muted-foreground/50",
  pending: "bg-warning",
  complete: "bg-success",
  danger: "bg-destructive",
  info: "bg-info",
  warning: "bg-warning",
};

export function statusDotClass(tone = "open") {
  return STATUS_DOT[tone] || STATUS_DOT.open;
}

/**
 * Generic status text -> tone.
 *
 * Why keywords instead of a table per doctype: a Workflow's states are admin
 * authored data that the frontend cannot enumerate. `workflow_state` is a Link
 * to the Workflow State doctype, so its values do not appear in the DocType
 * meta (see approvalMeta.getApprovalStates), and the Workflow doctype itself is
 * System Manager readable only. Matching the words an admin is likely to have
 * used gives every doctype a sensible colour without hard-coding a single one.
 *
 * Ordered most specific first, so "Pending Approval" is amber rather than being
 * swallowed by a broader rule further down.
 */
const STATUS_TONE_RULES = [
  [/reject/, "danger"],
  [/fail|invalid|declin/, "danger"],
  // Cancelled is inert, not an error, so it stays neutral.
  [/cancel/, "open"],
  // "Pending Approval" contains "approv", so the pending rule has to be tested
  // first -- otherwise an item still awaiting approval is coloured green.
  [/pending|await|waiting|in progress|processing|under review|in review/, "pending"],
  [/approv|accept/, "complete"],
  [/complet|clos|paid|settl|resolv|fulfil|deliver/, "complete"],
  [/draft|open|new|to do/, "open"],
  [/submit/, "info"],
];

/** Tone for a free-text status, defaulting to the neutral `open` tone. */
export function statusTone(value) {
  const text = String(value ?? "").trim().toLowerCase();
  if (!text) return "open";
  return STATUS_TONE_RULES.find(([re]) => re.test(text))?.[1] || "open";
}
