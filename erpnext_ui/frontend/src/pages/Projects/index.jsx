import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Plus, RefreshCcw, Search, Settings2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useHeader } from "../../context/HeaderContext";
import { useRole } from "../../context/RoleContext";
import { get, getMethod } from "../../services/api";
import { getDoctypeConfig } from "../../config/doctypes";
import ActionBar from "../../components/ActionBar";
import ListLayout from "../../components/ListLayout";
import Pagination from "../../components/Pagination";
import { ListRow } from "../../components/List/ListRow";
import DataTable from "../../components/List/DataTable";
import { StatusBadge } from "../../components/List/StatusBadge";
import { statusTone } from "../../components/List/statusTones";
import ViewSortControls from "../../components/List/ViewSortControls";
import ProjectKanbanCard from "./ProjectKanbanCard";

const DEFAULT_PAGE_SIZE = "20";
const PROJECT_PREFERENCE_KEY = "erpnext-ui:generic-list-preferences:v1";
export default function Projects() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setHeader } = useHeader();
  const { currentUser = "", userRoles = [] } = useRole();
  const canManageHealth = userRoles.includes("System Manager") || userRoles.includes("Administrator");
  const projectListConfig = getDoctypeConfig("Project").list;
  const preferenceScope = `${currentUser || "anonymous"}:Project`;
  const [preferenceOverrides, setPreferenceOverrides] = useState({});
  let storedPreferences = {};
  try {
    storedPreferences = JSON.parse(localStorage.getItem(PROJECT_PREFERENCE_KEY) || "{}")[preferenceScope] || {};
  } catch {
    storedPreferences = {};
  }
  const preferences = preferenceOverrides[preferenceScope] || storedPreferences;
  const views = projectListConfig.views || ["list"];
  const defaultView = views.includes(projectListConfig.defaultView) ? projectListConfig.defaultView : views[0];
  const view = views.includes(preferences.view) ? preferences.view : defaultView;
  const sortFields = projectListConfig.sortFields || ["modified", "creation", "name"];
  const defaultSort = projectListConfig.defaultSort || { field: "modified", direction: "desc" };
  const sortField = sortFields.includes(preferences.sortField) ? preferences.sortField : defaultSort.field;
  const sortDirection = preferences.sortDirection === "asc" ? "asc" : defaultSort.direction === "asc" ? "asc" : "desc";
  const setPreference = (patch) => {
    const next = { ...preferences, ...patch };
    try {
      const existing = JSON.parse(localStorage.getItem(PROJECT_PREFERENCE_KEY) || "{}");
      localStorage.setItem(PROJECT_PREFERENCE_KEY, JSON.stringify({ ...existing, [preferenceScope]: next }));
    } catch {
      // Keep the selected view/sort for this page even if browser storage is unavailable.
    }
    setPreferenceOverrides((current) => ({ ...current, [preferenceScope]: next }));
  };
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "inactive" ? "inactive" : "active";
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [selectedFilters, setSelectedFilters] = useState({});
  const [pageSizeSelection, setPageSizeSelection] = useState(DEFAULT_PAGE_SIZE);
  const [headerTarget, setHeaderTarget] = useState(null);
  const page = Math.max(0, Number.parseInt(params.get("page"), 10) || 0);
  const setPage = (value) => {
    const nextPage = typeof value === "function" ? value(page) : value;
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (nextPage > 0) next.set("page", String(nextPage));
      else next.delete("page");
      return next;
    });
  };
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState({ rows: [], counts: {} });
  const [projectHealth, setProjectHealth] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const frame = requestAnimationFrame(() => setHeaderTarget(document.getElementById("project-list-header-search")));
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput !== search) { setSearch(searchInput); setPage(0); setLoading(true); }
    }, 400);
    return () => clearTimeout(timer);
    // setPage changes URL state and is needed only when the search changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput, search]);
  useEffect(() => {
    setHeader({ title: t("projects.title"), subtitle: t("projects.subtitle"), breadcrumbs: [
      { label: t("common.home"), path: "/" }, { label: t("projects.title") },
    ], actions: [
      { label: t("manufacturing.newProject"), icon: Plus, variant: "btn-primary", onClick: () => navigate("/projects/Project/new") },
      { label: t("common.refresh"), icon: RefreshCcw, variant: "btn-outline-secondary", disabled: loading, onClick: () => setRefresh((value) => value + 1) },
      canManageHealth && { label: t("projects.health.settingsTitle"), icon: Settings2, variant: "btn-outline-secondary", onClick: () => navigate("/projects/health-settings") },
    ].filter(Boolean) });
    return () => setHeader({});
  }, [setHeader, t, navigate, loading, canManageHealth]);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true); setError(""); setProjectHealth({});
      const orFilters = search.trim() ? [["name", "like", `%${search.trim()}%`], ["project_name", "like", `%${search.trim()}%`]] : [];
      const filters = (value) => JSON.stringify([
        ["is_active", "=", value === "active" ? "Yes" : "No"],
        ...Object.entries(selectedFilters)
          .filter(([, filterValue]) => filterValue)
          .map(([field, filterValue]) => [field, "=", filterValue]),
      ]);
      try {
        const countsPromise = Promise.all(["active", "inactive"].map((value) =>
          get("method/frappe.client.get_count", {
            doctype: "Project",
            filters: filters(value),
            or_filters: JSON.stringify(orFilters),
          }),
        ));
        const fields = JSON.stringify(["name", "project_name", "company", "customer", "status", "percent_complete", "expected_end_date"]);
        const listParams = {
          fields,
          filters: filters(tab),
          or_filters: JSON.stringify(orFilters),
          order_by: `${sortField} ${sortDirection}`,
        };
        const requestedPageSize = pageSizeSelection === "all" ? null : Number(pageSizeSelection);
        const listPromise = requestedPageSize
          ? get("resource/Project", {
            ...listParams,
            limit_start: page * requestedPageSize,
            limit_page_length: requestedPageSize,
          })
          : null;
        const counts = await countsPromise;
        const countsByTab = {
          active: Number(counts[0].message) || 0,
          inactive: Number(counts[1].message) || 0,
        };
        // Frappe's list endpoint applies a default page length when the limit is
        // omitted, so "All" uses the matching server count as its explicit limit.
        const list = listPromise
          ? await listPromise
          : await get("resource/Project", {
            ...listParams,
            limit_start: 0,
            limit_page_length: Math.max(countsByTab[tab], 1),
          });
        let rows = list.data || [];
        const customerNames = [...new Set(rows.map((project) => project.customer).filter(Boolean))];
        const [healthResponse, customerResponse] = await Promise.all([
          getMethod("method/erpnext_ui.project_health.get_project_health", {
            projects: JSON.stringify(rows.map((project) => project.name)),
          }).catch(() => ({ projects: {} })),
          customerNames.length
            // Project resources cannot join Customer.image; look up only the logos needed by this page.
            ? get("resource/Customer", {
              fields: JSON.stringify(["name", "image"]),
              filters: JSON.stringify([["name", "in", customerNames]]),
              limit_page_length: customerNames.length,
            }).catch(() => null)
            : Promise.resolve(null),
        ]);
        const customerImages = Object.fromEntries((customerResponse?.data || []).map((customer) => [customer.name, customer.image]));
        rows = rows.map((project) => ({ ...project, customer_image: customerImages[project.customer] || "" }));
        if (active) setProjectHealth(healthResponse.projects || {});
        if (active) setResult({ rows, counts: countsByTab });
      } catch (e) { if (active) { setError(e); setResult({ rows: [], counts: {} }); } }
      finally { if (active) setLoading(false); }
    }, 0);
    return () => { active = false; clearTimeout(timer); };
  }, [tab, page, search, refresh, sortField, sortDirection, selectedFilters, pageSizeSelection]);
  const total = result.counts[tab] || 0;
  const effectivePageSize = pageSizeSelection === "all" ? Math.max(total, 1) : Number(pageSizeSelection);
  const listData = useMemo(() => result.rows.map((project) => ({
    title: project.project_name || project.name,
    subtitle: [project.name, project.company, project.customer].filter(Boolean).join(" • "),
    meta: `${t("projects.completion")}: ${Number(project.percent_complete || 0).toFixed(0)}%${project.expected_end_date ? ` • ${project.expected_end_date}` : ""}`,
    statusLabel: project.status,
    statusColor: statusTone(project.status),
    raw: project,
  })), [result.rows, t]);
  const columns = useMemo(() => [
    { id: "projectId", header: `${t("projects.projectId")} / ${t("manufacturing.project")}`, cell: (row) => <div className="min-w-0 leading-tight"><span className="block whitespace-nowrap">{row.raw.name}</span>{row.title !== row.raw.name && <span className="block max-w-xs truncate text-xs font-normal text-muted-foreground" title={row.title}>{row.title}</span>}</div> },
    { id: "company", header: t("store.filters.company"), hideBelow: "lg", cell: (row) => <span className="text-xs text-muted-foreground">{row.raw.company || "—"}</span> },
    { id: "customer", header: t("store.filters.customer"), hideBelow: "lg", cell: (row) => <span className="text-xs text-muted-foreground">{row.raw.customer || "—"}</span> },
    { id: "status", header: t("common.status"), cell: (row) => <StatusBadge tone={row.statusColor}>{row.statusLabel}</StatusBadge> },
    { id: "completion", header: t("projects.completion"), cell: (row) => <span className="text-xs tabular-nums">{Number(row.raw.percent_complete || 0).toFixed(0)}%</span> },
    { id: "due", header: t("projects.due"), cell: (row) => <span className="text-xs text-muted-foreground">{row.raw.expected_end_date || "—"}</span> },
  ], [t]);
  const openProject = (project) => navigate(`/projects/view/${encodeURIComponent(project.name)}`);
  const projectSortOptions = sortFields.map((field) => ({
    field,
    label: field === "project_name" ? t("projects.title") : field === "status" ? t("common.status") : field === "name" ? t("common.id") : field === "creation" ? t("common.created") : t("common.modified"),
  }));
  const projectToolbarLeading = (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <ViewSortControls
        views={views}
        view={view}
        onViewChange={(nextView) => setPreference({ view: nextView })}
        sortOptions={projectSortOptions}
        sortField={sortField}
        sortDirection={sortDirection}
        onSortFieldChange={(nextField) => { setPreference({ sortField: nextField }); setPage(0); }}
        onSortDirectionChange={(nextDirection) => { setPreference({ sortDirection: nextDirection }); setPage(0); }}
      />
      <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
        <span>{t("common.rowsPerPage")}</span>
        <select
          aria-label={t("common.rowsPerPage")}
          className="h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          value={pageSizeSelection}
          onChange={(event) => { setPageSizeSelection(event.target.value); setPage(0); }}
        >
          <option value="20">20</option>
          <option value="100">100</option>
          <option value="500">500</option>
          <option value="all">{t("common.all")}</option>
        </select>
      </label>
    </div>
  );
  const tabs = <div role="group" aria-label={t("projects.activity")} className="inline-flex shrink-0 items-center self-stretch">
    {["active", "inactive"].map((value) => <button key={value} type="button" aria-pressed={tab === value}
      className={`min-h-9 border-b-2 px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tab === value ? "border-primary bg-primary/10 text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
      onClick={() => { if (tab !== value) { setLoading(true); setParams({ tab: value }); } }}>
      {t(`projects.${value}`)}{result.counts[value] != null && !loading ? ` (${result.counts[value]})` : ""}
    </button>)}
  </div>;
  return <>
  {headerTarget && createPortal(<div className="flex items-center gap-2"><div className="relative w-40 2xl:w-60"><Search aria-hidden="true" className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input type="search" className="h-8 ps-8" aria-label={t("common.search")} placeholder={t("common.searchPlaceholder")} value={searchInput} onChange={(event) => setSearchInput(event.target.value)} /></div><span className="shrink-0 text-xs font-medium tabular-nums text-muted-foreground">{t("common.resultCount", { count: total })}</span><Button type="button" variant="outline" size="icon-sm" disabled={loading} onClick={() => setRefresh((value) => value + 1)} aria-label={t("common.refresh")} title={t("common.refresh")}><RefreshCcw /></Button></div>, headerTarget)}
  <ListLayout
    contentMode={view === "kanban" ? "kanban" : "auto"}
    loading={loading}
    error={error}
    onRetry={() => setRefresh((value) => value + 1)}
    tabs={tabs}
    topActions={
      <div className="w-full">
        <ActionBar
          leading={projectToolbarLeading}
          onSearch={setSearchInput}
          value={searchInput}
          resultCount={total}
          resultCountClassName={headerTarget ? "xl:hidden" : undefined}
          searchClassName={headerTarget ? "xl:hidden" : undefined}
          compact
          topBarSearch={false}
          inlineActions
          filterConfig={{ filters: [
            { field: "customer", label: t("store.filters.customer"), type: "link", doctype: "Customer" },
            { field: "status", label: t("common.status"), type: "select", options: ["Open", "Completed", "Cancelled"] },
            { field: "expected_end_date", label: t("projects.due"), type: "date" },
          ] }}
          selectedFilters={selectedFilters}
          onApplyFilters={(next) => { setSelectedFilters(next); setPage(0); }}
          onRemoveFilter={(field) => {
            setSelectedFilters((current) => {
              const next = { ...current };
              delete next[field];
              return next;
            });
            setPage(0);
          }}
          onClearFilters={() => { setSelectedFilters({}); setPage(0); }}
        />
      </div>
    }
    cards={view === "kanban" ? (
      <div className="grid grid-cols-1 items-stretch gap-3 p-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {listData.map((item) => <ProjectKanbanCard key={item.raw.name} project={item.raw} health={projectHealth[item.raw.name]} onOpen={openProject} />)}
      </div>
    ) : listData.map((item, index) => <ListRow key={item.raw.name} item={item} index={page * effectivePageSize + index + 1} onClick={openProject} />)}
    table={<DataTable columns={columns} data={listData} rowKey={(row) => row.raw.name} onRowClick={(row) => openProject(row.raw)} rowOffset={page * effectivePageSize} className="[&_th]:h-8 [&_th]:px-2.5 [&_td]:px-2.5 [&_td]:py-1" />}
    pagination={<Pagination currentPage={page + 1} totalPages={Math.max(1, Math.ceil(total / effectivePageSize))} totalItems={total} pageSize={effectivePageSize}
      disabled={loading} onPageChange={(value) => { setPage(value - 1); setLoading(true); }} />}
    isEmpty={!loading && !listData.length}
    emptyTitle={t(tab === "active" ? "projects.emptyActive" : "projects.emptyInactive")}
  /></>;
}
