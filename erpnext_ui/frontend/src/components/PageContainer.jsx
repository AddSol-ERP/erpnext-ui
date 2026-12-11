import { cn } from "cn";
import { CONTAINER_TIER } from "../config/containers";

/**
 * Page root wrapper: exactly one of the three widths in config/containers.js.
 *
 * It deliberately carries NO vertical padding: `<main>` in layout/AppShell.jsx
 * owns top and bottom padding for every shellMode, because pages used to each
 * pick their own (pt-1 / pt-2 / pt-4 / py-6) on top of whatever the shell
 * already applied, so the same page sat 8px, 16px, 24px or 40px below the top
 * bar depending on which route it was reached from. Padding here as well would
 * double it again.
 */
export default function PageContainer({ variant = "list", className = "", children }) {
  return (
    <div
      className={cn(
        "mx-auto w-full",
        CONTAINER_TIER[variant] || CONTAINER_TIER.list,
        className,
      )}
    >
      {children}
    </div>
  );
}
