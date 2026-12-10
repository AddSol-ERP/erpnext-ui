import { useParams, useSearchParams } from "react-router-dom";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatProject, useProjectNames } from "../useProjectNames";
import { useHeader } from "../../../context/HeaderContext";
import ActionBar from "../../../components/ActionBar";
import Pagination from "../../../components/Pagination";
import ListLayout from "../../../components/ListLayout";
import { ListRow } from "../../../components/List/ListRow";
import DataTable from "../../../components/List/DataTable";
import { StatusBadge } from "../../../components/List/StatusBadge";
import { Button } from "@/components/ui/button";
import useListPagination from "../../../hooks/useListPagination";
import { get } from "../../../services/api";
import { listFilterHandlers } from "../../../lib/filterChips";
import JobCardPreviewModal from "./JobCardPreviewModal";
import WorkstationQueue from "./WorkstationQueue";

import ProductionTabs from "../ProductionTabs";
import { JOB_CARD_TABS, jobCardActionsFor } from "../actions";

const getStatus = (row, t) => {
  if (row.status === "Completed")
    return { label: t("production.statusCompleted"), color: "complete" };
  if (row.status === "Work In Progress")
    return { label: t("production.statusInProgress"), color: "pending" };
  if (row.status === "Open") return { label: t("common.open"), color: "open" };
  return { label: row.status || t("production.statusUnknown"), color: "open" };
};

export default function JobCardsList() {
  const { setHeader } = useHeader();
  const { t } = useTranslation();
  const { workstation } = useParams();

  const [searchParams, setSearchParams] = useSearchParams();
  const tab = ["ongoing", "waiting", "completed"].includes(searchParams.get("tab")) ? searchParams.get("tab") : "all";
  const [counts, setCounts] = useState({});
  const [data, setData] = useState([]);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const requestId = useRef(0);

  const [previewDoc, setPreviewDoc] = useState(null);
  const [showPreview, setShowPreview] = useState(false);

  const [selectedFilters, setSelectedFilters] = useState({});
  const [cuttingAvailable, setCuttingAvailable] = useState(false);

  useEffect(() => {
    if (!workstation) return;
    let active = true;
    get("method/erpnext_ui.api.get_job_card_cutting_capability")
      .then((result) => { if (active) setCuttingAvailable(!!result.message?.available); })
      .catch(() => { if (active) setCuttingAvailable(false); });
    return () => { active = false; };
  }, [workstation]);

  const {
    page,
    setPage,
    totalItems,
    setTotal,
    totalPages,
    resetPage,
    limit_start,
    limit_page_length,
  } = useListPagination({ pageSize: 10 });

  const filterUi = useMemo(
    () => listFilterHandlers(setSelectedFilters, resetPage),
    [resetPage],
  );

  const filterConfig = {
    filters: [
      { label: t("production.projectFilter"), field: "project", type: "link", doctype: "Project" },
      {
        label: t("production.workOrder"),
        field: "work_order",
        type: "link",
        doctype: "Work Order",
      },
      {
        label: t("production.operation"),
        field: "operation",
        type: "link",
        doctype: "Operation",
      },
      ...(workstation && cuttingAvailable ? [{ label: t("production.cuttingRequired"), field: "custom_cutting_required", type: "select", options: [{ value: "1", label: t("common.yes") }, { value: "0", label: t("common.no") }] }] : []),
    ],
  };

  const loadData = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      if (workstation) await get(`resource/Workstation/${encodeURIComponent(workstation)}`);
      const filters = [
        ["docstatus", "!=", 2],
        ["status", "not in", ["Cancelled"]],
      ];
      if (workstation) filters.push(["workstation", "=", workstation]);

      Object.entries(selectedFilters).forEach(([k, v]) => {
        if (v) filters.push([k, "=", v]);
      });

      const baseFilters = [...filters];
      if (tab !== "all") filters.push(["status", "in", JOB_CARD_TABS[tab]]);

      const params = {
        fields: JSON.stringify([
          "name",
          "work_order",
          "operation",
          "project",
          "production_item",
          ...(workstation && cuttingAvailable ? ["custom_cutting_required"] : []),
          "status",
          "for_quantity",
          "total_completed_qty",
          "modified",
        ]),
        filters: JSON.stringify(filters),
        order_by: "modified desc",
        limit_start,
        limit_page_length,
      };

      const orFilters = debouncedSearch
        ? [
            ["name", "like", `%${debouncedSearch}%`],
            ["operation", "like", `%${debouncedSearch}%`],
            ["work_order", "like", `%${debouncedSearch}%`],
          ]
        : [];
      if (orFilters.length) params.or_filters = JSON.stringify(orFilters);

      const [listRes, countRes, tabCounts] = await Promise.all([
        get("resource/Job Card", params),
        get("method/frappe.client.get_count", {
          doctype: "Job Card",
          filters: JSON.stringify(filters),
          ...(orFilters.length && { or_filters: JSON.stringify(orFilters) }),
        }),
        Promise.all(["all", "ongoing", "waiting", "completed"].map(async (key) => {
          const result = await get("method/frappe.client.get_count", {
            doctype: "Job Card",
            filters: JSON.stringify(key === "all" ? baseFilters : [...baseFilters, ["status", "in", JOB_CARD_TABS[key]]]),
            ...(orFilters.length && { or_filters: JSON.stringify(orFilters) }),
          });
          return [key, result.message || 0];
        })),
      ]);

      if (id !== requestId.current) return;
      setCounts(Object.fromEntries(tabCounts));
      setData(listRes.data || []);
      setTotal(countRes.message || 0);
    } catch (e) {
      if (id !== requestId.current) return;
      console.error(e);
      setError(e);
      setData([]);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [
    tab,
    debouncedSearch,
    selectedFilters,
    limit_start,
    limit_page_length,
    setTotal,
    workstation,
    cuttingAvailable,
  ]);

  const loadRef = useRef(loadData);
  useEffect(() => { loadRef.current = loadData; }, [loadData]);

  useEffect(() => {
    setHeader({
      title: workstation || t("production.jobCards"),
      subtitle: workstation ? t("production.workstationJobsHelp") : t("production.jobCardsSubtitle"),
      breadcrumbs: [
        { label: t("common.home"), path: "/" },
        { label: t("nav.production"), path: "/production" },
        ...(workstation ? [{ label: t("production.workstationsTitle"), path: "/production/workstations" }, { label: workstation }] : [{ label: t("production.jobCards") }]),
      ],
      actions: [
        {
          label: t("common.refresh"),
          variant: "btn-outline-primary",
          onClick: () => loadRef.current(),
        },
      ],
    });

    return () => setHeader({});
  }, [setHeader, t, workstation]);

  const handleSearch = useCallback(
    (q) => {
      setDebouncedSearch(q);
      resetPage();
    },
    [resetPage],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadData();
    return () => { requestId.current += 1; };
  }, [loadData]);

  const projectNames = useProjectNames(data.map((row) => row.project));
  const listData = useMemo(
    () =>
      data.map((row) => {
        const status = getStatus(row, t);
        return {
          title: row.name,
          subtitle: [formatProject(row.project, projectNames[row.project]), row.production_item, t("production.jobSubtitle", {
            operation: row.operation || "-",
            work_order: row.work_order || "-",
          })].filter(Boolean).join(" · "),
          meta: `${row.total_completed_qty || 0} / ${row.for_quantity || 0}`,
          status: status.color,
          statusLabel: status.label,
          raw: { ...row, project_name: projectNames[row.project] },
        };
      }),
    [data, t, projectNames],
  );

  const columns = useMemo(
    () => [
      {
        id: "name",
        header: t("common.name"),
        cell: (row) => (
          <div className="min-w-0">
            <div className="truncate font-medium">{row.title}</div>
            <div className="truncate text-xs text-muted-foreground" title={row.subtitle}>
              {row.subtitle}
            </div>
          </div>
        ),
      },
      {
        id: "meta",
        header: t("common.total"),
        hideBelow: "md",
        cellClassName: "tabular-nums",
        cell: (row) => row.meta,
      },
      {
        id: "status",
        header: t("common.status"),
        cell: (row) => (
          <StatusBadge tone={row.status}>{row.statusLabel}</StatusBadge>
        ),
      },
      {
        id: "actions",
        header: t("common.actions"),
        cell: (row) => <Button type="button" size="sm" variant="outline" onClick={(event) => { event.stopPropagation(); setPreviewDoc(row.raw); setShowPreview(true); }}>{workstation && jobCardActionsFor(row.raw.status).includes("start") ? t("production.reviewAndStart") : workstation && jobCardActionsFor(row.raw.status).includes("resume") ? t("production.reviewAndResume") : t("production.viewApprovals")}</Button>,
      },
    ],
    [t, workstation],
  );

  return (
    <>
      <JobCardPreviewModal
        show={showPreview}
        onClose={() => setShowPreview(false)}
        doc={previewDoc}
        onSuccess={loadData}
      />

      <ListLayout
        tabs={<ProductionTabs value={tab} counts={counts} onChange={(next) => {
          const params = new URLSearchParams(searchParams);
          params.set("tab", next);
          setSearchParams(params, { replace: true });
          resetPage();
        }} />}
        contentMode={workstation ? "children" : "auto"}
        loading={loading}
        error={error}
        onRetry={loadData}
        actionBar={
          <ActionBar
            onSearch={handleSearch}
            resultCount={totalItems}
            filterConfig={filterConfig}
            selectedFilters={selectedFilters}
            onPrint={() => window.print()}
            {...filterUi}
          />
        }
        children={workstation ? <WorkstationQueue rows={listData} onOpen={(card) => { setPreviewDoc(card); setShowPreview(true); }} /> : undefined}
        cards={
          <div className="card-stack flex flex-col gap-2.5">
            {listData.map((item, idx) => (
              <ListRow
                key={idx}
                item={item}
                index={limit_start + idx + 1}
                onClick={(doc) => {
                  setPreviewDoc(doc);
                  setShowPreview(true);
                }}
                actions={<Button type="button" size="sm" variant="outline" onClick={(event) => { event.stopPropagation(); setPreviewDoc(item.raw); setShowPreview(true); }}>{workstation && jobCardActionsFor(item.raw.status).includes("start") ? t("production.reviewAndStart") : workstation && jobCardActionsFor(item.raw.status).includes("resume") ? t("production.reviewAndResume") : t("production.viewApprovals")}</Button>}
              />
            ))}
          </div>
        }
        table={
          <DataTable
            columns={columns}
            data={listData}
            rowKey={(row) => row.raw?.name}
            onRowClick={(row) => {
              setPreviewDoc(row.raw);
              setShowPreview(true);
            }}
            loading={loading}
            rowOffset={limit_start}
          />
        }
        pagination={
          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={setPage}
            totalItems={totalItems}
            pageSize={limit_page_length}
            disabled={loading}
          />
        }
        isEmpty={!loading && listData.length === 0}
        emptyTitle={t("production.emptyJobCards")}
      />
    </>
  );
}
