import { ArrowDown, ArrowUp, LayoutGrid, List, SlidersHorizontal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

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
  const directionLabel = t(sortDirection === "asc" ? "common.ascending" : "common.descending");

  return (
    <div className="flex items-center gap-2 [&_button[aria-pressed=true]]:bg-primary/10 [&_button[aria-pressed=true]]:text-primary [&_button[aria-pressed=true]:hover]:bg-primary/15">
    <div className="hidden items-center gap-2 sm:flex">
      {views.length > 1 && <div className="flex items-center rounded-lg border border-border p-0.5" role="group" aria-label={t("common.view")}>
        {views.includes("list") && <Button type="button" variant={view === "list" ? "secondary" : "ghost"} size="icon-sm" aria-label={t("common.listView")} aria-pressed={view === "list"} onClick={() => onViewChange("list")}><List /></Button>}
        {views.includes("kanban") && <Button type="button" variant={view === "kanban" ? "secondary" : "ghost"} size="icon-sm" aria-label={t("common.kanbanView")} aria-pressed={view === "kanban"} onClick={() => onViewChange("kanban")}><LayoutGrid /></Button>}
      </div>}
      {sortOptions.length > 0 && <>
        <Select value={sortField} onValueChange={onSortFieldChange}>
          <SelectTrigger aria-label={t("common.sortBy")} className="min-w-32 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent position="popper" align="end">{sortOptions.map((option) => <SelectItem key={option.field} value={option.field}>{option.label}</SelectItem>)}</SelectContent>
        </Select>
        <Button type="button" variant="outline" size="icon-sm" aria-label={`${t("common.sortDirection")}: ${directionLabel}`} title={`${t("common.sortDirection")}: ${directionLabel}`} onClick={() => onSortDirectionChange(sortDirection === "asc" ? "desc" : "asc")}>
          {sortDirection === "asc" ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
        </Button>
      </>}
    </div>
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="icon-sm" className="sm:hidden" aria-label={t("common.viewAndSort")} title={t("common.viewAndSort")}>
          <SlidersHorizontal />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 space-y-4 p-3">
        {views.length > 1 && <div className="space-y-2">
          <div className="text-xs font-medium text-muted-foreground">{t("common.view")}</div>
          <div className="flex gap-1 rounded-lg bg-muted p-1" role="group" aria-label={t("common.view")}>
            {views.includes("list") && <Button type="button" variant="ghost" size="sm" className="flex-1 text-xs aria-pressed:bg-primary/10 aria-pressed:text-primary aria-pressed:hover:bg-primary/15" aria-label={t("common.listView")} aria-pressed={view === "list"} onClick={() => onViewChange("list")}><List />{t("common.listView")}</Button>}
            {views.includes("kanban") && <Button type="button" variant="ghost" size="sm" className="flex-1 text-xs aria-pressed:bg-primary/10 aria-pressed:text-primary aria-pressed:hover:bg-primary/15" aria-label={t("common.kanbanView")} aria-pressed={view === "kanban"} onClick={() => onViewChange("kanban")}><LayoutGrid />{t("common.kanbanView")}</Button>}
          </div>
        </div>}
        {sortOptions.length > 0 && <div className="space-y-2">
          <div className="text-xs font-medium text-muted-foreground">{t("common.sortBy")}</div>
          <div className="flex items-center gap-2">
            <Select value={sortField} onValueChange={onSortFieldChange}>
              <SelectTrigger aria-label={t("common.sortBy")} className="min-w-0 flex-1 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent position="popper" align="start">{sortOptions.map((option) => <SelectItem key={option.field} value={option.field}>{option.label}</SelectItem>)}</SelectContent>
            </Select>
            <Button type="button" variant="outline" size="icon-sm" className="shrink-0" aria-label={`${t("common.sortDirection")}: ${directionLabel}`} title={`${t("common.sortDirection")}: ${directionLabel}`} onClick={() => onSortDirectionChange(sortDirection === "asc" ? "desc" : "asc")}>
              {sortDirection === "asc" ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
            </Button>
          </div>
        </div>}
      </PopoverContent>
    </Popover>
    </div>
  );
}
