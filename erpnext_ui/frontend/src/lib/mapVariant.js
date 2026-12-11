/**
 * Maps legacy Bootstrap action variants (used across all pages'
 * setHeader calls) onto shadcn Button variants without touching pages.
 */
export function mapVariant(variant = "") {
  switch (variant) {
    case "btn-success":
      // The tokenized `success` variant on ui/button — not a raw
      // `bg-success` class, which bypasses status/brand theming
      // (design language §4; the raw-palette gate in .smoke-tmp/rules.jsx
      // fails the build on one).
      return { variant: "success", className: "" };
    case "btn-outline-primary":
      return {
        variant: "outline",
        className: "border-primary/40 text-primary hover:bg-primary/10",
      };
    case "btn-outline-secondary":
      return { variant: "outline", className: "" };
    case "btn-outline-danger":
      return { variant: "destructive", className: "" };
    default:
      return { variant: "default", className: "" };
  }
}

export default mapVariant;
