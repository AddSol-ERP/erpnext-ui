/**
 * The ONLY three container widths this app is allowed to have
 * (design language §6, docs/UI_DESIGN_REVIEW.md).
 *
 *   list  1600px — hub landings and list pages, where density is the point
 *   form   1100px — forms, where the eye has to travel back and forth
 *   read    5xl  — long-form reading surfaces (settings prose, previews)
 *
 * Lives in config/ rather than in components/PageContainer.jsx because a page
 * root whose class is a conditional expression (GenericForm builds four
 * variants in one ternary) cannot wrap itself in the component — it has to
 * interpolate the width. Exporting the table from the component file would
 * also trip react-refresh/only-export-components.
 */
export const CONTAINER_TIER = {
  list: "max-w-[1600px]",
  form: "max-w-[1100px]",
  read: "max-w-5xl",
};
