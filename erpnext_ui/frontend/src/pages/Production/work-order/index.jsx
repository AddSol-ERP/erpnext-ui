import { useNavigate, useSearchParams } from "react-router-dom";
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
import useListPagination from "../../../hooks/useListPagination";
import { get } from "../../../services/api";
import { listFilterHandlers } from "../../../lib/filterChips";

import ProductionTabs from "../ProductionTabs";
import { WORK_ORDER_TABS } from "../actions";

const getStatus = (row, t) => {
  if (row.status === "Completed")
    return { label: t("production.statusCompleted"), color: "complete" };
  if (row.status === "In Process")
    return { label: t("production.statusInProgress"), color: "pending" };
  if (row.status === "Not Started")
    return { label: t("common.open"), color: "open" };

  return { label: row.status || t("production.statusUnknown"), color: "open" };
};

export default function WorkOrderList() {
  const { setHeader } = useHeader();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [searchParams, setSearchParams] = useSearchParams();
  const tab = ["ongoing", "waiting", "completed"].includes(searchParams.get("tab")) ? searchParams.get("tab") : "all";
  const [counts, setCounts] = useState({});
  const [data, setData] = useState([]);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [selectedFilters, setSelectedFilters] = useState({});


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
        label: t("production.item"),
        field: "production_item",
        type: "link",
        doctype: "Item",
      },
    ],
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const filters = [["docstatus", "!=", 2]];

      Object.entries(selectedFilters).forEach(([k, v]) => {
        if (v) filters.push([k, "=", v]);
      });

      const baseFilters = [...filters];
      if (tab !== "all") filters.push(["status", "in", WORK_ORDER_TABS[tab]]);

      const params = {
        fields: JSON.stringify([
          "name",
          "production_item",
          "project",
          "qty",
          "produced_qty",
          "status",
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
            ["production_item", "like", `%${debouncedSearch}%`],
          ]
        : [];
      if (orFilters.length) params.or_filters = JSON.stringify(orFilters);

      const [listRes, countRes, tabCounts] = await Promise.all([
        get("resource/Work Order", params),
        get("method/frappe.client.get_count", {
          doctype: "Work Order",
          filters: JSON.stringify(filters),
          ...(orFilters.length && { or_filters: JSON.stringify(orFilters) }),
        }),
        Promise.all(["all", "ongoing", "waiting", "completed"].map(async (key) => {
          const result = await get("method/frappe.client.get_count", {
            doctype: "Work Order",
            filters: JSON.stringify(key === "all" ? baseFilters : [...baseFilters, ["status", "in", WORK_ORDER_TABS[key]]]),
            ...(orFilters.length && { or_filters: JSON.stringify(orFilters) }),
          });
          return [key, result.message || 0];
        })),
      ]);

      setCounts(Object.fromEntries(tabCounts));
      setData(listRes.data || []);
      setTotal(countRes.message || 0);
    } catch (e) {
      console.error(e);
      setError(e);
      setData([]);
    } finally {
      setLoading(false);
    }
  }, [
    tab,
    debouncedSearch,
    selectedFilters,
    limit_start,
    limit_page_length,
    setTotal,
  ]);

  const loadRef = useRef(loadData);
  useEffect(() => { loadRef.current = loadData; }, [loadData]);

  useEffect(() => {
    setHeader({
      title: t("production.workOrders"),
      subtitle: t("production.workOrdersSubtitle"),
      breadcrumbs: [
        { label: t("common.home"), path: "/" },
        { label: t("nav.production"), path: "/production" },
        { label: t("production.workOrders") },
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
  }, [loadData]);

  const projectNames = useProjectNames(data.map((row) => row.project));
  const listData = useMemo(
    () =>
      data.map((row) => {
        const status = getStatus(row, t);
        return {
          title: row.name,
          subtitle: [formatProject(row.project, projectNames[row.project]), row.production_item].filter(Boolean).join(" · "),
          meta: `${row.produced_qty || 0} / ${row.qty || 0}`,
          status: status.color,
          statusLabel: status.label,
          raw: row,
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
    ],
    [t],
  );

  return (
    <>
      <ListLayout
        tabs={<ProductionTabs value={tab} counts={counts} onChange={(next) => {
          const params = new URLSearchParams(searchParams);
          params.set("tab", next);
          setSearchParams(params, { replace: true });
          resetPage();
        }} />}
        contentMode="auto"
        loading={loading}
        error={error}
        onRetry={loadData}
        actionBar={
          <ActionBar
            onSearch={handleSearch}
            resultCount={totalItems}
            filterConfig={filterConfig}
            selectedFilters={selectedFilters}
            {...filterUi}
          />
        }
        cards={
          <div className="card-stack flex flex-col gap-2.5">
            {listData.map((item, i) => (
              <ListRow
                key={i}
                item={item}
                index={limit_start + i + 1}
                onClick={(doc) => {
                  navigate(doc.project ? `/projects/view/${encodeURIComponent(doc.project)}/work-order/${encodeURIComponent(doc.name)}/review` : `/production/work-order/${encodeURIComponent(doc.name)}/review`);
                }}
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
              navigate(row.raw.project ? `/projects/view/${encodeURIComponent(row.raw.project)}/work-order/${encodeURIComponent(row.raw.name)}/review` : `/production/work-order/${encodeURIComponent(row.raw.name)}/review`);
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
        emptyTitle={t("production.emptyWorkOrders")}
      />
    </>
  );
}
