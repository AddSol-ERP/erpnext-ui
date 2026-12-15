import { createElement, useState } from "react";

/** Decorative record image with a title-based fallback. */
export default function RecordImage({ src, title, icon: Icon, imageClassName = "", sizeClassName = "size-10" }) {
  const [failedSrc, setFailedSrc] = useState(null);
  const words = String(title || "").trim().split(/\s+/u).filter(Boolean);
  const initials = words.length > 1
    ? `${Array.from(words[0])[0]}${Array.from(words[1])[0]}`
    : Array.from(words[0] || "").slice(0, 2).join("");

  if (src && src !== failedSrc) {
    return <img src={src} alt="" onError={() => setFailedSrc(src)} className={`${sizeClassName} shrink-0 rounded-lg border border-border/60 ${imageClassName}`} />;
  }

  return <span aria-hidden="true" className={`flex ${sizeClassName} shrink-0 items-center justify-center rounded-lg bg-primary/10 text-xs font-semibold uppercase text-primary`}>{initials || createElement(Icon, { className: "size-4" })}</span>;
}
