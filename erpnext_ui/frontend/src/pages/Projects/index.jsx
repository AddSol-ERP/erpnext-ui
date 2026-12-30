import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FolderKanban, Plus, RefreshCcw, Search, Settings2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useHeader } from "../../context/HeaderContext";
import { useRole } from "../../context/RoleContext";
import { get, getMethod } from "../../services/api";
import { getDoctypeConfig } from "../../config/doctypes";
import ActionBar from "../../components/ActionBar";
import RecordListLayout from "../../components/List/RecordListLayout";
import Pagination from "../../components/Pagination";
import { ListRow } from "../../components/List/ListRow";
import DataTable from "../../components/List/DataTable";
import { StatusBadge } from "../../components/List/StatusBadge";
import { statusTone } from "../../components/List/statusTones";
import ProjectKanbanCard from "./ProjectKanbanCard";
import RecordGrid from "../../components/List/RecordGrid";
import RecordImage from "../../components/List/RecordImage";

const DEFAULT_PAGE_SIZE = "20";
const PROJECT_PREFERENCE_KEY = "erpnext-ui:generic-list-preferences:v1";
const PROJECT_STATUS_TABS = [
  { id: "active", status: "Open", label: "projects.active" },
  { id: "on-hold", status: "On hold", label: "projects.onHold" },
  { id: "completed", status: "Completed", label: "projects.completed" },
];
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
  const tab = PROJECT_STATUS_TABS.some((item) => item.id === params.get("tab")) ? params.get("tab") : "active";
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
    ].filter(Boolean) });
    return () => setHeader({});
  }, [setHeader, t, navigate, loading, canManageHealth]);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true); setError(""); setProjectHealth({});
      const orFilters = search.trim() ? [["name", "like", `%${search.trim()}%`], ["project_name", "like", `%${search.trim()}%`]] : [];
      const filters = (value) => JSON.stringify([
        ["status", "=", PROJECT_STATUS_TABS.find((item) => item.id === value)?.status || "Open"],
        ...Object.entries(selectedFilters)
          .filter(([field, filterValue]) => field !== "status" && filterValue)
          .map(([field, filterValue]) => [field, "=", filterValue]),
      ]);
      try {
        const countsPromise = Promise.all(PROJECT_STATUS_TABS.map(({ id }) =>
          get("method/frappe.client.get_count", {
            doctype: "Project",
            filters: filters(id),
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
        const countsByTab = Object.fromEntries(PROJECT_STATUS_TABS.map(({ id }, index) => [id, Number(counts[index].message) || 0]));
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
  const tabs = <div role="group" aria-label={t("projects.activity")} className="inline-flex shrink-0 items-center self-stretch">
    {PROJECT_STATUS_TABS.map(({ id, label }) => <button key={id} type="button" aria-pressed={tab === id}
      className={`min-h-9 border-b-2 px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tab === id ? "border-primary bg-primary/10 text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
      onClick={() => { if (tab !== id) { setLoading(true); setParams({ tab: id }); } }}>
      {t(label)}{result.counts[id] != null && !loading ? ` (${result.counts[id]})` : ""}
    </button>)}
  </div>;
  return <>
  {headerTarget && createPortal(<div className="flex items-center gap-2"><div className="relative w-40 2xl:w-60"><Search aria-hidden="true" className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input type="search" className="h-8 ps-8" aria-label={t("common.search")} placeholder={t("common.searchPlaceholder")} value={searchInput} onChange={(event) => setSearchInput(event.target.value)} /></div><span className="shrink-0 text-xs font-medium tabular-nums text-muted-foreground">{t("common.resultCount", { count: total })}</span>{canManageHealth && <Button type="button" variant="outline" size="icon-sm" onClick={() => navigate("/projects/health-settings")} aria-label={t("projects.health.settingsTitle")} title={t("projects.health.settingsTitle")}><Settings2 /></Button>}<Button type="button" variant="outline" size="icon-sm" disabled={loading} onClick={() => setRefresh((value) => value + 1)} aria-label={t("common.refresh")} title={t("common.refresh")}><RefreshCcw /></Button></div>, headerTarget)}
  <RecordListLayout
    view={view} views={views} onViewChange={(nextView) => setPreference({ view: nextView })}
    sortOptions={projectSortOptions} sortField={sortField} sortDirection={sortDirection}
    onSortFieldChange={(nextField) => { setPreference({ sortField: nextField }); setPage(0); }}
    onSortDirectionChange={(nextDirection) => { setPreference({ sortDirection: nextDirection }); setPage(0); }}
    loading={loading}
    error={error}
    onRetry={() => setRefresh((value) => value + 1)}
    tabs={tabs}
    topActions={
      <div className="w-full">
        <ActionBar
          onSearch={setSearchInput}
          value={searchInput}
          resultCount={total}
          rowClassName={headerTarget ? "xl:hidden" : undefined}
          resultCountClassName={headerTarget ? "xl:hidden" : undefined}
          searchClassName={headerTarget ? "xl:hidden" : undefined}
          compact
          topBarSearch={false}
          filterConfig={{ filters: [
            { field: "customer", label: t("store.filters.customer"), type: "link", doctype: "Customer" },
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
    grid={
      <RecordGrid>
        {listData.map((item) => <ProjectKanbanCard key={item.raw.name} project={item.raw} health={projectHealth[item.raw.name]} onOpen={openProject} />)}
      </RecordGrid>
    }
    listCards={listData.map((item) => <ListRow key={item.raw.name} item={item} leading={<RecordImage title={item.title} icon={FolderKanban} sizeClassName="size-7" />} onClick={openProject} />)}
    table={<DataTable columns={columns} data={listData} rowKey={(row) => row.raw.name} onRowClick={(row) => openProject(row.raw)} showIndex={false} leadingCell={(row) => <RecordImage title={row.title} icon={FolderKanban} sizeClassName="size-7" />} className="[&_th]:h-8 [&_th]:px-2.5 [&_td]:px-2.5 [&_td]:py-1" />}
    pagination={<Pagination currentPage={page + 1} totalPages={Math.max(1, Math.ceil(total / effectivePageSize))} totalItems={total} pageSize={effectivePageSize}
      pageSizeValue={pageSizeSelection}
      onPageSizeChange={(value) => { setPageSizeSelection(value); setPage(0); setLoading(true); }}
      disabled={loading} onPageChange={(value) => { setPage(value - 1); setLoading(true); }} />}
    isEmpty={!loading && !listData.length}
    emptyTitle={t(tab === "active" ? "projects.emptyActive" : tab === "on-hold" ? "projects.emptyOnHold" : "projects.emptyCompleted")}
  /></>;
}
