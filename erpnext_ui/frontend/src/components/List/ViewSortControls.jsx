import { LayoutGrid, List } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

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
    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto" aria-label={t("common.viewAndSort")}>
      {views.length > 1 ? (
        <div className="flex items-center rounded-md border border-border p-0.5" role="group" aria-label={t("common.view")}>
          {views.includes("list") ? (
            <Button type="button" variant={view === "list" ? "secondary" : "ghost"} size="icon-sm" aria-label={t("common.listView")} aria-pressed={view === "list"} onClick={() => onViewChange("list")}>
              <List />
            </Button>
          ) : null}
          {views.includes("kanban") ? (
            <Button type="button" variant={view === "kanban" ? "secondary" : "ghost"} size="icon-sm" aria-label={t("common.kanbanView")} aria-pressed={view === "kanban"} onClick={() => onViewChange("kanban")}>
              <LayoutGrid />
            </Button>
          ) : null}
        </div>
      ) : null}
      {sortOptions.length ? (
        <>
          <label className="sr-only" htmlFor="generic-list-sort-field">{t("common.sortBy")}</label>
          <select id="generic-list-sort-field" value={sortField} onChange={(event) => onSortFieldChange(event.target.value)} className="h-9 min-w-32 max-w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {sortOptions.map((option) => <option key={option.field} value={option.field}>{option.label}</option>)}
          </select>
          <label className="sr-only" htmlFor="generic-list-sort-direction">{t("common.sortDirection")}</label>
          <select id="generic-list-sort-direction" value={sortDirection} onChange={(event) => onSortDirectionChange(event.target.value)} className="h-9 min-w-24 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <option value="asc">{t("common.ascending")}</option>
            <option value="desc">{t("common.descending")}</option>
          </select>
        </>
      ) : null}
    </div>
  );
}
