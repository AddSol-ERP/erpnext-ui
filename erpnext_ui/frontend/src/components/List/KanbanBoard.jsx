import { FileText, FolderKanban, UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StatusBadge } from "./StatusBadge";

const CARD_ICONS = { folder: FolderKanban, document: FileText, user: UserRound };

/** Responsive status columns for the generic parent-document list. */
export default function KanbanBoard({
  items,
  onItemClick,
  cardFields = [],
  imageField,
  icon = "document",
  fieldLabels = {},
  titleLines = 0,
  renderActions,
  renderMetrics,
  groupByStatus = true,
}) {
  const { t } = useTranslation();
  const groups = [];
  const hasStatus = groupByStatus && items.some((item) => item.statusLabel);
  for (const item of items) {
    const label = hasStatus ? item.statusLabel || t("common.noStatus") : t("common.records");
    let group = groups.find((entry) => entry.label === label);
    if (!group) {
      group = { label, color: item.statusColor || "open", items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }

  const Icon = CARD_ICONS[icon] || FileText;
  const renderCard = (item, showStatus) => {
    const image = imageField && item.raw?.[imageField];
    return (
      <article key={item.raw?.name} className="min-w-0 overflow-hidden rounded-md border border-border/70 bg-card shadow-sm">
        <button
          type="button"
          onClick={() => onItemClick(item.raw)}
          className="flex w-full min-w-0 items-start gap-3 p-3 text-start transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {image ? (
            <img src={image} alt="" className="size-10 shrink-0 rounded-md border border-border/60 object-cover" />
          ) : (
            <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"><Icon className="size-5" /></span>
          )}
          <span className="min-w-0 flex-1">
            <span
              className={`text-sm font-semibold text-foreground ${titleLines === 2 ? "line-clamp-2 h-10 leading-5 break-words" : "block break-words"}`}
              title={titleLines === 2 ? item.title : undefined}
            >
              {item.title}
            </span>
            {item.subtitle ? <span className="mt-0.5 block break-words text-xs text-muted-foreground">{item.subtitle}</span> : null}
            {item.meta ? <span className="mt-1 block break-words text-xs text-muted-foreground">{item.metaHeader}: {item.meta}</span> : null}
          </span>
          {showStatus && item.statusLabel ? <StatusBadge tone={item.statusColor}>{item.statusLabel}</StatusBadge> : null}
        </button>
      {renderMetrics ? <div className="border-t border-border/50 px-3 py-2">{renderMetrics(item)}</div> : null}
        {cardFields.length ? (
          <dl className="grid grid-cols-1 gap-x-3 gap-y-1 border-t border-border/50 px-3 py-2 text-xs sm:grid-cols-2">
            {cardFields.map((field) => {
              const value = item.raw?.[field];
              if (value == null || value === "") return null;
              return (
                <div key={field} className="min-w-0">
                  <dt className="text-muted-foreground">{fieldLabels[field] || field}</dt>
                  <dd className="break-words font-medium text-foreground">{String(value)}</dd>
                </div>
              );
            })}
          </dl>
        ) : null}
        {renderActions ? <div className="border-t border-border/50 px-3 py-2" onClick={(event) => event.stopPropagation()}>{renderActions(item)}</div> : null}
      </article>
    );
  };

  if (!hasStatus) {
    return (
      <div className="grid grid-cols-1 items-start gap-3 p-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {items.map((item) => renderCard(item, true))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 items-start gap-3 p-3 sm:grid-cols-2 xl:grid-cols-3">
      {groups.map((group) => (
        <section key={group.label} aria-label={group.label} className="min-w-0 rounded-lg border border-border/70 bg-muted/20">
          <header className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
            <StatusBadge tone={group.color}>{group.label}</StatusBadge>
            </div>
            <span className="text-xs tabular-nums text-muted-foreground">{group.items.length}</span>
          </header>
          <div className="grid grid-cols-1 gap-2 p-2 sm:grid-cols-2">
            {group.items.map((item) => renderCard(item, false))}
          </div>
        </section>
      ))}
    </div>
  );
}
