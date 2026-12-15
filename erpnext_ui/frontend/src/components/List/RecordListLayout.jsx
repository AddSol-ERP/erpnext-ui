import ListLayout from "../ListLayout";
import ViewSortControls from "./ViewSortControls";

/** Shared list/grid shell; callers supply their own records and actions. */
export default function RecordListLayout({ view, views, onViewChange, sortOptions, sortField, sortDirection, onSortFieldChange, onSortDirectionChange, listCards, grid, ...layoutProps }) {
  const controls = views.length > 1 || sortOptions.length > 0 ? (
    <ViewSortControls views={views} view={view} onViewChange={onViewChange}
      sortOptions={sortOptions} sortField={sortField} sortDirection={sortDirection}
      onSortFieldChange={onSortFieldChange} onSortDirectionChange={onSortDirectionChange} />
  ) : null;
  return <ListLayout {...layoutProps} contentMode={view === "kanban" ? "kanban" : "auto"}
    tabsActions={controls} cards={view === "kanban" ? grid : listCards} />;
}
