import { EYEBROW_CLASS } from "../config/typography";

/**
 * The app's section heading (design language §7).
 *
 * `as` / `titleId` exist so a call site can keep heading semantics and its
 * aria-labelledby wiring: the Dashboard's two sections are `<h2>`s referenced
 * by a `<section aria-labelledby>`, and rendering them as divs would quietly
 * remove the page's only top-level headings for screen-reader users.
 */
export default function Section({
  title,
  as,
  titleId,
  className = "",
  children,
}) {
  // Derived in the body rather than destructured with a default: `as` is a
  // parameter, and no-unused-vars checks parameters against `argsIgnorePattern`
  // (unset here) rather than `varsIgnorePattern`, so a destructured `as: TitleTag`
  // is reported as unused even though JSX references it.
  const TitleTag = as || "div";
  return (
    <div className={`mb-3 ${className}`}>
      {title && (
        <TitleTag id={titleId} className={`mb-3 ${EYEBROW_CLASS}`}>
          {title}
        </TitleTag>
      )}
      {children}
    </div>
  );
}
