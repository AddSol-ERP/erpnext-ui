import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import ActionBar from "../../../components/ActionBar";
import AppModal from "../../../components/AppModal";
import ListLayout from "../../../components/ListLayout";
import { StatusBadge } from "../../../components/List/StatusBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { useHeader } from "../../../context/HeaderContext";
import { listFilterHandlers } from "../../../lib/filterChips";
import { get } from "../../../services/api";
import { jobCardPath } from "../job-cards/jobCardRoutes";
import { makeFinishedGoodsCards } from "./progress";

const stages = ["pending", "inProgress", "completed"];
const stagesTone = { pending: "open", inProgress: "pending", completed: "complete" };

export default function FinishedGoodsBoard() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setHeader } = useHeader();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filters, setFilters] = useState({});
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const label = useCallback((key) => t(`finishedGoods.${key}`), [t]);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await get("method/erpnext_ui.finished_goods_board.get_board");
      setData(response.message);
    } catch (e) { setError(e); } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);
  useEffect(() => {
    setHeader({ title: label("title"), subtitle: label("subtitle"), breadcrumbs: [
      { label: t("common.home"), path: "/" }, { label: t("nav.production"), path: "/production" }, { label: label("title") },
    ], actions: [{ label: t("common.refresh"), variant: "btn-outline-secondary", onClick: load }] });
    return () => setHeader({});
  }, [setHeader, t, label, load]);
  const filterConfig = { filters: [
    { label: label("salesOrder"), field: "sales_order", type: "link", doctype: "Sales Order" },
    { label: label("project"), field: "project", type: "link", doctype: "Project" },
    { label: label("workOrder"), field: "work_order", type: "link", doctype: "Work Order" },
    { label: label("jobCard"), field: "job_card", type: "link", doctype: "Job Card" },
    { label: label("workstation"), field: "workstation", type: "link", doctype: "Workstation" },
    { label: label("operation"), field: "operation", type: "link", doctype: "Operation" },
    { label: label("item"), field: "item", type: "link", doctype: "Item" },
    { label: label("customer"), field: "customer", type: "link", doctype: "Customer" },
    { label: label("status"), field: "stage", type: "select", options: stages.map((value) => ({ value, label: label(value) })) },
    { label: label("dueFrom"), field: "due_from", type: "date" },
    { label: label("dueTo"), field: "due_to", type: "date" },
    { label: label("attention"), field: "attention", type: "select", options: [{ value: "overdue", label: label("overdue") }, { value: "stopped", label: label("stopped") }] },
  ] };
  const filterHandlers = useMemo(() => listFilterHandlers(setFilters, () => {}), []);
  const cards = useMemo(() => makeFinishedGoodsCards(data || {}), [data]);
  const filtered = useMemo(() => cards.filter((card) => {
    const matches = ["sales_order", "item", "customer"].every((key) => !filters[key] || card[key] === filters[key])
      && (!filters.project || card.project === filters.project || card.workOrders.some((order) => order.project === filters.project));
    const orders = card.workOrders.filter((order) => !filters.work_order || order.name === filters.work_order);
    const names = new Set(orders.map((order) => order.name));
    const jobMatch = !filters.job_card && !filters.workstation && !filters.operation || card.progress.operations.some((job) => names.has(job.workOrder) && (!filters.job_card || job.name === filters.job_card) && (!filters.workstation || job.workstation === filters.workstation) && (!filters.operation || job.operation === filters.operation));
    const term = search.trim().toLowerCase();
    const due = String(card.due_date || "").slice(0, 10);
    const now = new Date();
    const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
    const attention = !filters.attention || (filters.attention === "overdue" && due && due < today && card.progress.stage !== "completed")
      || (filters.attention === "stopped" && (card.workOrders.some((order) => order.status === "Stopped") || card.progress.operations.some((job) => job.status === "On Hold")));
    return matches && (!filters.work_order || orders.length > 0) && jobMatch && (!filters.stage || card.progress.stage === filters.stage)
      && (!filters.due_from || due >= filters.due_from) && (!filters.due_to || (due && due <= filters.due_to)) && attention
      && (!term || [card.item, card.item_name, card.sales_order, card.project, ...card.workOrders.map((order) => order.name), ...card.progress.operations.map((job) => job.name)].some((value) => String(value || "").toLowerCase().includes(term)));
  }), [cards, filters, search]);
  const chosen = cards.find((card) => card.id === selected);
  return <>
    <ListLayout contentMode="kanban" loading={loading} error={error} onRetry={load} isEmpty={!filtered.length}
      emptyTitle={label("empty")} emptyDescription={data && (!data.sales_available || !data.jobs_available) ? label("permissionNote") : label("emptyHelp")}
      actionBar={<ActionBar onSearch={setSearch} resultCount={filtered.length} filterConfig={filterConfig} selectedFilters={filters} {...filterHandlers} />}
      cards={<div className="space-y-4 p-3">
        <p className="text-xs text-muted-foreground">{label("quantityNote")}</p>
        {data && (!data.sales_available || !data.jobs_available) && <p role="status" className="text-sm text-muted-foreground">{label("permissionNote")}</p>}
        <div className="grid items-start gap-3 lg:grid-cols-3">
          {stages.map((stage) => {
            const items = filtered.filter((card) => card.progress.stage === stage);
            return <section key={stage} aria-label={label(stage)} className="min-w-0 space-y-2 bg-muted/30 p-2">
              <h2 className="flex items-center justify-between gap-2 px-1 text-sm font-semibold">{label(stage)} <span className="text-muted-foreground">{items.length}</span></h2>
              {items.length === 0 && <p className="px-1 py-2 text-xs text-muted-foreground">{label("noItems")}</p>}
              {items.map((card) => <Card key={card.id} size="sm"><CardContent className="space-y-2">
                <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="break-words font-semibold">{card.item_name || card.item}</p><p className="break-all text-xs text-muted-foreground">{card.item}</p></div><StatusBadge tone={stagesTone[stage]}>{label(stage)}</StatusBadge></div>
                <p className="text-xs text-muted-foreground">{[card.sales_order, card.project].filter(Boolean).join(" · ") || label("standalone")}</p>
                <div className="flex justify-between gap-2 text-xs"><span>{label("visibleProduced")}</span><span className="tabular-nums">{card.progress.produced} / {card.progress.required ?? "—"} {card.uom}</span></div>
                {card.progress.required && <Progress value={Math.min(100, 100 * card.progress.produced / card.progress.required)} aria-label={label("visibleProduced")} />}
                {card.due_date && <p className="text-xs text-muted-foreground">{label("due")}: {String(card.due_date).slice(0, 10)}</p>}
                <Button variant="outline" size="sm" onClick={() => setSelected(card.id)}>{label("details")}</Button>
              </CardContent></Card>)}
            </section>;
          })}
        </div>
      </div>} />
    <AppModal show={!!chosen} onClose={() => setSelected(null)} title={chosen?.item_name || chosen?.item || label("details")}>
      {chosen && <div className="space-y-4 text-sm">
        <p className="text-muted-foreground">{label("quantityNote")}</p>
        <p>{label("visibleProduced")}: {chosen.progress.produced} / {chosen.progress.required ?? "—"} {chosen.uom}</p>
        <p>{label("salesOrder")}: {chosen.sales_order || "—"} · {label("project")}: {chosen.project || "—"}</p>
        <h3 className="font-semibold">{label("workOrders")}</h3>
        {chosen.workOrders.length === 0 && <p className="text-muted-foreground">{label("noWorkOrders")}</p>}
        {chosen.workOrders.map((order) => <div key={order.name} className="border-b border-border pb-2">
          <Button variant="link" className="h-auto p-0" onClick={() => navigate(order.project ? `/projects/view/${encodeURIComponent(order.project)}/work-order/${encodeURIComponent(order.name)}/review` : `/production/work-order/${encodeURIComponent(order.name)}/review`)}>{order.name}</Button>
          <p className="text-xs text-muted-foreground">{order.status} · {order.produced_qty || 0} / {order.qty} {order.uom}</p>
          {chosen.progress.operations.filter((job) => job.workOrder === order.name).map((job) => <p key={job.name} className="mt-1 break-words text-xs"><Button variant="link" className="h-auto p-0 text-xs" onClick={() => navigate(jobCardPath(job.name))}>{job.name}</Button> · {job.operation} · {job.workstation || "—"} · {job.status} · {job.completedQty ?? "—"} / {job.forQty ?? "—"}</p>)}
        </div>)}
        <p className="text-xs text-muted-foreground">{label("operationNote")}</p>
      </div>}
    </AppModal>
  </>;
}
