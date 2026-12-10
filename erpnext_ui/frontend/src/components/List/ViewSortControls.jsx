import { ArrowDown, ArrowUp, LayoutGrid, List } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

function ViewButtons({ views, view, onViewChange, compact = false, t }) {
  if (views.length <= 1) return null;
  return <div className={`flex items-center rounded-md border border-border p-0.5 ${compact ? "w-fit" : ""}`} role="group" aria-label={t("common.view")}>
    {views.includes("list") ? <Button type="button" variant={view === "list" ? "secondary" : "ghost"} size="icon-sm" aria-label={t("common.listView")} aria-pressed={view === "list"} onClick={() => onViewChange("list")}><List /></Button> : null}
    {views.includes("kanban") ? <Button type="button" variant={view === "kanban" ? "secondary" : "ghost"} size="icon-sm" aria-label={t("common.kanbanView")} aria-pressed={view === "kanban"} onClick={() => onViewChange("kanban")}><LayoutGrid /></Button> : null}
  </div>;
}

function SortControls({ sortOptions, sortField, sortDirection, onSortFieldChange, onSortDirectionChange, t, compact = false }) {
  if (!sortOptions.length) return null;
  const directionLabel = t(sortDirection === "asc" ? "common.ascending" : "common.descending");
  return <div className={compact ? "flex min-w-0 items-center gap-2" : "contents"}>
    <label className="sr-only" htmlFor={compact ? "mobile-list-sort-field" : "generic-list-sort-field"}>{t("common.sortBy")}</label>
    <select id={compact ? "mobile-list-sort-field" : "generic-list-sort-field"} value={sortField} onChange={(event) => onSortFieldChange(event.target.value)} className={`${compact ? "min-w-0 flex-1" : "min-w-32 max-w-full"} h-9 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}>
      {sortOptions.map((option) => <option key={option.field} value={option.field}>{option.label}</option>)}
    </select>
    <Button type="button" variant="outline" size="icon" className="size-9 shrink-0" aria-label={`${t("common.sortDirection")}: ${directionLabel}`} title={`${t("common.sortDirection")}: ${directionLabel}`} onClick={() => onSortDirectionChange(sortDirection === "asc" ? "desc" : "asc")}>
      {sortDirection === "asc" ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
    </Button>
  </div>;
}

export default function ViewSortControls({
  views,
  view,
  onViewChange,
  sortOptions,
  sortField,
  sortDirection,
  onSortFieldChange,
  onSortDirectionChange,
}) {
  const { t } = useTranslation();

  return (
    <div className="flex w-auto items-center justify-end gap-2" aria-label={t("common.viewAndSort")}>
      <div className="hidden items-center gap-2 sm:flex">
        <ViewButtons views={views} view={view} onViewChange={onViewChange} t={t} />
        <SortControls sortOptions={sortOptions} sortField={sortField} sortDirection={sortDirection} onSortFieldChange={onSortFieldChange} onSortDirectionChange={onSortDirectionChange} t={t} />
      </div>
      <Popover>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" size="icon-sm" className="sm:hidden" aria-label={t("common.viewAndSort")} title={t("common.viewAndSort")}><List /></Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-72 space-y-3 p-3">
          <div className="text-sm font-medium">{t("common.viewAndSort")}</div>
          <ViewButtons views={views} view={view} onViewChange={onViewChange} compact t={t} />
          <SortControls sortOptions={sortOptions} sortField={sortField} sortDirection={sortDirection} onSortFieldChange={onSortFieldChange} onSortDirectionChange={onSortDirectionChange} t={t} compact />
        </PopoverContent>
      </Popover>
    </div>
  );
}
