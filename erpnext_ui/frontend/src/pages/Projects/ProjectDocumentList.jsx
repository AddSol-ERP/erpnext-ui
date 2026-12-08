import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { get } from "../../services/api";
import { useHeader } from "../../context/HeaderContext";
import ActionBar from "../../components/ActionBar";
import ListLayout from "../../components/ListLayout";
import Pagination from "../../components/Pagination";
import { StatusBadge } from "../../components/List/StatusBadge";
import { statusTone } from "../../components/List/statusTones";
import { projectDocumentKinds, projectDocumentPath } from "./projectDocuments";

export default function ProjectDocumentList() {
  const { project, kind } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setHeader } = useHeader();
  const [params] = useSearchParams();
  const [filters, setFilters] = useState(() => params.get("status") ? { status: params.get("status") } : {});
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState({ rows: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const requestId = useRef(0);
  const config = projectDocumentKinds[kind];
  const filterConfig = useMemo(() => ({ filters: [
    { field: "status", label: t("common.status"), type: "select", options: [...new Set(["Draft", "Submitted", "Pending", "Partially Ordered", "Ordered", "Transferred", "Completed", "Closed", "Stopped", "To Receive and Bill", "To Receive", "To Bill", filters.status].filter(Boolean))] },
    ...(kind === "requests" ? [{ field: "request_type", label: t("store.giveItems.requestType"), type: "select", options: ["Purchase", "Material Transfer", "Material Issue", "Manufacture", "Customer Provided"] }] : []),
  ] }), [kind, t, filters.status]);
  const load = useCallback(async () => {
    if (!config) return;
    const id = ++requestId.current;
    setLoading(true); setError(null);
    try { const response = await get("method/erpnext_ui.project_dashboard.documents", { project, kind, search, status: filters.status, request_type: filters.request_type, start: (page - 1) * 20, limit: 20 }); if (id === requestId.current) setResult(response.message); }
    catch (e) { if (id === requestId.current) { setError(e); setResult({ rows: [], total: 0 }); } }
    finally { if (id === requestId.current) setLoading(false); }
  }, [project, kind, search, filters, page, config]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    return () => { requestId.current += 1; };
  }, [load]);
  useEffect(() => {
    setHeader({ title: config ? t(config.label) : t("common.noData"), subtitle: project, breadcrumbs: [{ label: t("projects.title"), path: "/projects" }, { label: project, path: `/projects/view/${encodeURIComponent(project)}` }, { label: config ? t(config.label) : kind }] });
    return () => setHeader({});
  }, [project, kind, config, setHeader, t]);
  if (!config) return <p>{t("common.noData")}</p>;
  return <ListLayout loading={loading} error={error} onRetry={load} isEmpty={!result.rows.length} emptyTitle={t("projects.noProjectDocuments")}
    actionBar={<ActionBar onSearch={(value) => { setSearch(value); setPage(1); }} resultCount={result.total} filterConfig={filterConfig} selectedFilters={filters} onApplyFilters={(value) => { setFilters(value); setPage(1); }} onClearFilters={() => { setFilters({}); setPage(1); }} onRemoveFilter={(field) => { setFilters((prev) => { const next = { ...prev }; delete next[field]; return next; }); setPage(1); }} />}
    pagination={<Pagination currentPage={page} totalPages={Math.max(1, Math.ceil(result.total / 20))} onPageChange={setPage} totalItems={result.total} pageSize={20} />}>
    <div className="divide-y divide-border/60">{result.rows.map((row) => <button key={row.name} type="button" className="flex w-full flex-wrap items-start gap-3 px-4 py-3 text-start hover:bg-muted/40" onClick={() => navigate(projectDocumentPath(project, kind, row))}>
      <span className="min-w-0 flex-1"><span className="block font-medium text-primary">{row.name}</span><span className="block text-xs text-muted-foreground">{[row.date, row.supplier, row.item, row.context?.work_order, row.context?.job_card].filter(Boolean).join(" · ")}</span>{row.items?.length > 0 && <span className="mt-1 block text-xs text-muted-foreground">{row.items.map((item) => `${item.item_code || "—"}: ${item.qty ?? "—"} ${item.uom || ""}${kind === "purchase_orders" && item.received_qty != null ? ` (${t("projects.receivedQuantity", { qty: item.received_qty })})` : ""}`).join(" · ")}</span>}</span>
      {row.type && <StatusBadge tone="open">{row.type}</StatusBadge>}<StatusBadge tone={statusTone(row.status)}>{row.status || (Number(row.docstatus) === 0 ? t("common.draft") : t("production.statusSubmitted"))}</StatusBadge>
    </button>)}</div>
  </ListLayout>;
}
