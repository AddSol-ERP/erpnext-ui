import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const DEFAULT_COLOR = "var(--brand-primary)";

/**
 * Module tile used across hub pages (Dashboard, HR, Sales, ...).
 * API: { tile: { icon, title, description, color?, badge?, badgeTone?, createRoute?, titleKey?, descriptionKey? }, onClick }
 * `badgeTone: "muted"` for a count that is NOT an alarm (0 pending); default is the danger tint.
 * `tile.icon` is a lucide-react component (config resolves string names via
 * PURPOSE_ICONS); string icon classes are no longer supported — the
 * bootstrap-icons dependency they referred to was removed.
 * Optional `titleKey`/`descriptionKey` resolve through i18next when present.
 * Sharp base — corners injected by parent via gridCorners.
 */
export default function ActionTile({ tile, onClick, className = "" }) {
  const { t } = useTranslation();
  const color = tile.color || DEFAULT_COLOR;
  const Icon = tile.icon;
  const isStringIcon = typeof Icon === "string";
  const title = tile.titleKey ? t(tile.titleKey) : tile.title;
  const description = tile.descriptionKey
    ? t(tile.descriptionKey)
    : tile.description;

  return (
    <div
      className={`group flex h-full cursor-pointer flex-col bg-card p-3 text-card-foreground ring-1 ring-foreground/10 transition-all hover:-translate-y-0.5 hover:shadow-lg hover:shadow-primary/10 hover:ring-primary/40 focus-visible:outline-2 focus-visible:outline-ring ${className}`}
      onClick={() => onClick(tile)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick(tile);
        }
      }}
    >
      {/* HEADER */}
      <div className="flex items-center gap-2.5">
        <div
          className="flex size-9 shrink-0 items-center justify-center rounded-lg"
          style={{
            background: `color-mix(in srgb, ${color} 12%, transparent)`,
          }}
        >
          {isStringIcon ? (
            <i className={Icon} style={{ color, fontSize: 20 }} />
          ) : (
            <Icon className="size-5" style={{ color }} />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold" title={title}>{title}</div>
          <div className="truncate text-xs text-muted-foreground" title={description}>
            {description}
          </div>
        </div>

        {tile.badge ? (
          <Badge
            variant="outline"
            className={
              tile.badgeTone === "muted"
                ? "shrink-0 tabular-nums"
                : "shrink-0 bg-destructive/15 text-destructive ring-destructive/30 dark:text-destructive"
            }
          >
            {tile.badge}
          </Badge>
        ) : null}
        {tile.createRoute && (
          <Button
            // `icon-lg` = size-9 -> 32.4px at the 14.4px root font, not the
            // hand-rolled `size-8` this used to be: 28.8px is under the 32px
            // touch floor, and going through `ui/button` is what AGENTS.md §4
            // asks for -- it brings the shared focus ring with it, which the
            // bare <button> never had.
            size="icon-lg"
            className="shrink-0 rounded-full"
            onClick={(e) => {
              e.stopPropagation();
              onClick(tile, true);
            }}
            aria-label={t("common.new")}
            type="button"
          >
            <Plus className="size-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
