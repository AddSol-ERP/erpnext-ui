import { useProjectHeading } from "@/pages/Production/useProjectNames";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { get } from "../../services/api";
import { useHeader } from "../../context/HeaderContext";
import ActionBar from "../../components/ActionBar";
import ListLayout from "../../components/ListLayout";
import { ListRow } from "../../components/List/ListRow";
import DataTable from "../../components/List/DataTable";
import Pagination from "../../components/Pagination";
import AppModal from "../../components/AppModal";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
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
  const [itemDocument, setItemDocument] = useState(null);
  const [itemSearch, setItemSearch] = useState("");
  const [itemPage, setItemPage] = useState(1);
  const requestId = useRef(0);
  const heading = useProjectHeading(project);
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
    const root = `/projects/view/${encodeURIComponent(project)}`;
    setHeader({ title: config ? [t(config.label), heading].filter(Boolean).join(" · ") : t("common.noData"), breadcrumbs: [{ label: t("projects.title"), path: "/projects" }, { label: project, path: root }, { label: config ? t(config.label) : kind }] });
    return () => setHeader({});
  }, [heading, project, kind, config, setHeader, t]);
  const modalKinds = ["plans", "requests", "purchase_orders", "receipts", "stock"];
  const itemRows = (itemDocument?.items || []).filter((item) => [item.item_code, item.item_name, item.description].filter(Boolean).join(" ").toLowerCase().includes(itemSearch.trim().toLowerCase()));
  const itemPageSize = 10;
  const shownItems = itemRows.slice((itemPage - 1) * itemPageSize, itemPage * itemPageSize);
  const openItems = (row) => { setItemDocument(row); setItemSearch(""); setItemPage(1); };
  const statusLabel = (row) => row.status || (Number(row.docstatus) === 0 ? t("common.draft") : t("production.statusSubmitted"));
  const itemSummary = (row) => (row.items || []).map((item) => [item.item_code, item.item_name && item.item_name !== item.item_code ? item.item_name : null, item.qty != null ? `${item.qty} ${item.uom || ""}` : null].filter(Boolean).join(" · ")).join("; ");
  const rowAction = (row) => modalKinds.includes(kind) && <Button type="button" size="sm" variant="outline" onClick={(event) => { event.stopPropagation(); openItems(row); }} onKeyDown={(event) => event.stopPropagation()}>{t(kind === "plans" ? "projects.viewFinishedGoods" : "projects.viewProjectItems", { count: row.items?.length || 0 })}</Button>;
  const listData = result.rows.map((row) => ({ raw: row, title: row.name, subtitle: [row.date, row.supplier, row.context?.work_order, row.context?.job_card, !modalKinds.includes(kind) ? itemSummary(row) : null].filter(Boolean).join(" · "), statusLabel: statusLabel(row), statusColor: statusTone(row.status) }));
  const columns = [
    { id: "name", header: t("common.name"), cell: (entry) => <div className="min-w-0"><span className="block font-medium">{entry.title}</span><span className="block text-xs text-muted-foreground">{[entry.raw.supplier, entry.raw.context?.work_order, entry.raw.context?.job_card].filter(Boolean).join(" · ")}</span></div> },
    { id: "date", header: t("common.date"), hideBelow: "lg", cell: (entry) => entry.raw.date || "—" },
    ...(!modalKinds.includes(kind) ? [{ id: "item", header: t("projects.itemDescription"), cell: (entry) => <div className="space-y-1">{entry.raw.items?.map((item, index) => <div key={`${item.item_code || "item"}-${index}`}><span className="font-medium">{item.item_code || "—"}</span>{item.item_name && item.item_name !== item.item_code && ` · ${item.item_name}`}{item.qty != null && ` · ${item.qty} ${item.uom || ""}`}{item.description && item.description !== item.item_name && item.description !== item.item_code && <span className="line-clamp-2 text-muted-foreground">{item.description}</span>}</div>)}</div> }] : []),
    ...(["requests", "stock"].includes(kind) ? [{ id: "type", header: t("store.giveItems.requestType"), cell: (entry) => entry.raw.type ? <StatusBadge tone="open">{entry.raw.type}</StatusBadge> : "—" }] : []),
    { id: "status", header: t("common.status"), cell: (entry) => <StatusBadge tone={entry.statusColor}>{entry.statusLabel}</StatusBadge> },
    ...(modalKinds.includes(kind) ? [{ id: "actions", header: t("common.actions"), cell: (entry) => rowAction(entry.raw) }] : []),
  ];
  const root = `/projects/view/${encodeURIComponent(project)}`;
  const canCreate = result.project === project && result.kind === kind && result.can_create;
  const projectState = { project, company: result.company };
  const createConfig = {
    plans: { label: t("projects.newProductionPlan"), run: () => navigate(`${root}/manufacturing`) },
    boms: { label: t("manufacturing.createBom"), run: () => navigate(`${root}/bom/create`) },
    orders: { label: t("manufacturing.prepareOrders"), run: () => navigate(`${root}/manufacturing?step=orders`) },
    requests: { label: t("projects.newMaterialRequest") },
    purchase_orders: { label: t("projects.newPurchaseOrder"), run: () => navigate("/purchase/Purchase%20Order/new", { state: { projectContext: projectState } }) },
    receipts: { label: t("projects.newPurchaseReceipt"), run: () => navigate("/store/purchase-receipt", { state: { projectContext: projectState } }) },
    stock: { label: t("projects.newStockMovement"), run: () => navigate("/store/stock-entry", { state: { projectContext: projectState } }) },
  }[kind];
  if (!config) return <p>{t("common.noData")}</p>;
  const createNotice = createConfig && !loading && !canCreate
    ? <span role="status" className="text-xs text-muted-foreground">{result.project === project && result.kind === kind && result.can_create === false ? t("projects.createPermissionDenied") : t("projects.planCreateUnavailable")}</span>
    : null;
  const addButton = createConfig && <Button type="button" size="icon-sm" className="size-9" disabled={!canCreate} onClick={createConfig.run} aria-label={createConfig.label} title={createConfig.label}><Plus /></Button>;
  const floatingCreateAction = kind === "requests" ? <DropdownMenu><DropdownMenuTrigger asChild>{addButton}</DropdownMenuTrigger><DropdownMenuContent side="top" align="end">{["purchase", "transfer", "indent", "production", "customerProvided"].map((purpose) => <DropdownMenuItem key={purpose} onSelect={() => navigate(`/store/material-request/purpose/${purpose}/new`, { state: projectState })}>{t(`store.purposes.${purpose}.title`)}</DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu> : addButton;
  const statusOptions = Object.entries(result.statuses || {}).sort(([a], [b]) => a.localeCompare(b));
  const statusTags = <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("common.status")}>
    <button type="button" aria-pressed={!filters.status} className={`rounded-full px-2.5 py-1 text-xs font-medium ${!filters.status ? "bg-primary/15 text-primary ring-1 ring-primary/40" : "text-muted-foreground hover:bg-muted"}`} onClick={() => { setFilters((current) => { const next = { ...current }; delete next.status; return next; }); setPage(1); }}>{t("store.scopes.all")}</button>
    {statusOptions.map(([status, count]) => <button key={status} type="button" aria-pressed={filters.status === status} className={`rounded-full px-2.5 py-1 text-xs font-medium ${filters.status === status ? "bg-primary/15 text-primary ring-1 ring-primary/40" : "text-muted-foreground hover:bg-muted"}`} onClick={() => { setFilters((current) => ({ ...current, status })); setPage(1); }}>{status} ({count})</button>)}
  </div>;
  const labeledAddButton = createConfig && <Button type="button" size="sm" disabled={!canCreate} onClick={createConfig.run}><Plus />{createConfig.label}</Button>;
  const filterRowCreateAction = kind === "requests" ? <DropdownMenu><DropdownMenuTrigger asChild>{labeledAddButton}</DropdownMenuTrigger><DropdownMenuContent side="top" align="end">{["purchase", "transfer", "indent", "production", "customerProvided"].map((purpose) => <DropdownMenuItem key={purpose} onSelect={() => navigate(`/store/material-request/purpose/${purpose}/new`, { state: projectState })}>{t(`store.purposes.${purpose}.title`)}</DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu> : labeledAddButton;
  return <><ListLayout contentMode="auto" topActions={createNotice} floatingAction={floatingCreateAction} loading={loading} error={error} onRetry={load} isEmpty={!result.rows.length} emptyTitle={t("projects.noProjectDocuments")}
    actionBar={<ActionBar filterRowContent={statusTags} hiddenChipFields={["status"]} filterRowAction={filterRowCreateAction} onSearch={(value) => { setSearch(value); setPage(1); }} resultCount={result.total} filterConfig={filterConfig} selectedFilters={filters} onApplyFilters={(value) => { setFilters(value); setPage(1); }} onClearFilters={() => { setFilters({}); setPage(1); }} onRemoveFilter={(field) => { setFilters((prev) => { const next = { ...prev }; delete next[field]; return next; }); setPage(1); }} />}
    pagination={<Pagination currentPage={page} totalPages={Math.max(1, Math.ceil(result.total / 20))} onPageChange={setPage} totalItems={result.total} pageSize={20} />}
    cards={<div className="card-stack flex flex-col gap-2">{listData.map((entry, index) => <ListRow key={entry.raw.name} item={entry} index={(page - 1) * 20 + index + 1} onClick={(row) => navigate(projectDocumentPath(project, kind, row))} actions={<>{entry.raw.type && <StatusBadge tone="open">{entry.raw.type}</StatusBadge>}{rowAction(entry.raw)}</>} />)}</div>}
    table={<DataTable columns={columns} data={listData} rowKey={(entry) => entry.raw.name} onRowClick={(entry) => navigate(projectDocumentPath(project, kind, entry.raw))} rowOffset={(page - 1) * 20} loading={loading} />}
  />
  <AppModal show={!!itemDocument} onClose={() => setItemDocument(null)} width="xl" title={t(kind === "plans" ? "projects.finishedGoodsTitle" : "projects.projectItemsTitle", { name: itemDocument?.name || "" })}>
    <div className="space-y-3"><p className="text-sm text-muted-foreground">{t("projects.projectItemsHelp")}</p><Input value={itemSearch} onChange={(event) => { setItemSearch(event.target.value); setItemPage(1); }} placeholder={t("projects.searchProjectItems")} aria-label={t("projects.searchProjectItems")} />
      {!itemRows.length ? <p className="py-4 text-sm text-muted-foreground">{t("projects.noMatchingProjectItems")}</p> : <div className="overflow-x-auto"><table className="w-full text-start text-sm"><thead><tr className="border-b border-border/60 text-xs text-muted-foreground"><th className="p-2 text-start">{t("projects.itemCode")}</th><th className="p-2 text-start">{t("projects.itemDescription")}</th><th className="p-2 text-end">{t("projects.itemQuantity")}</th>{kind === "purchase_orders" && <th className="p-2 text-end">{t("projects.receivedLabel")}</th>}</tr></thead><tbody>{shownItems.map((item, index) => <tr key={`${item.item_code || "item"}-${(itemPage - 1) * itemPageSize + index}`} className="border-b border-border/40"><td className="p-2 font-medium">{item.item_code || "—"}</td><td className="p-2"><span>{item.item_name || "—"}</span>{item.description && item.description !== item.item_name && item.description !== item.item_code && <span className="block whitespace-pre-wrap text-xs text-muted-foreground">{item.description}</span>}</td><td className="whitespace-nowrap p-2 text-end">{item.qty ?? "—"} {item.uom || ""}</td>{kind === "purchase_orders" && <td className="p-2 text-end">{item.received_qty ?? "—"} {item.uom || ""}</td>}</tr>)}</tbody></table></div>}
      {itemRows.length > itemPageSize && <Pagination currentPage={itemPage} totalPages={Math.ceil(itemRows.length / itemPageSize)} onPageChange={setItemPage} totalItems={itemRows.length} pageSize={itemPageSize} />}
    </div>
  </AppModal></>;
}
