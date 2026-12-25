import { useProjectNames } from "@/pages/Production/useProjectNames";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CalendarDays, ChevronDown, Package } from "lucide-react";
import ActionBar from "../../../components/ActionBar";
import AppModal from "../../../components/AppModal";
import ListLayout from "../../../components/ListLayout";
import Pagination from "../../../components/Pagination";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Progress } from "@/components/ui/progress";
import { statusDotClass } from "../../../components/List/statusTones";
import { EYEBROW_CLASS } from "../../../config/typography";
import { useHeader } from "../../../context/HeaderContext";
import { listFilterHandlers } from "../../../lib/filterChips";
import { get } from "../../../services/api";
import { jobCardPath } from "../job-cards/jobCardRoutes";
import { makeFinishedGoodsCards } from "./progress";

const stages = ["pending", "inProgress", "completed"];
const stageAppearance = {
  pending: "info",
  inProgress: "pending",
  completed: "complete",
};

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
  const [showHistory, setShowHistory] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [stock, setStock] = useState({});
  const [stockFailed, setStockFailed] = useState(false);
  const [mobileStage, setMobileStage] = useState("pending");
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
    setHeader({ contentVerticalPadding: false, title: label("title"), subtitle: label("subtitle"), breadcrumbs: [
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
  const names = useProjectNames(cards.map((card) => card.project));
  const filtered = useMemo(() => cards.filter((card) => {
    const matches = ["sales_order", "item", "customer"].every((key) => !filters[key] || card[key] === filters[key])
      && (!filters.project || card.project === filters.project || card.workOrders.some((order) => order.project === filters.project));
    const orders = card.workOrders.filter((order) => !filters.work_order || order.name === filters.work_order);
    const orderNames = new Set(orders.map((order) => order.name));
    const jobMatch = !filters.job_card && !filters.workstation && !filters.operation || card.progress.operations.some((job) => orderNames.has(job.workOrder) && (!filters.job_card || job.name === filters.job_card) && (!filters.workstation || job.workstation === filters.workstation) && (!filters.operation || job.operation === filters.operation));
    const term = search.trim().toLowerCase();
    const due = String(card.due_date || "").slice(0, 10);
    const now = new Date();
    const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
    const attention = !filters.attention || (filters.attention === "overdue" && due && due < today && card.progress.stage !== "completed")
      || (filters.attention === "stopped" && (card.workOrders.some((order) => order.status === "Stopped") || card.progress.operations.some((job) => job.status === "On Hold")));
    return matches && (!filters.work_order || orders.length > 0) && jobMatch && (!filters.stage || card.progress.stage === filters.stage)
      && (!filters.due_from || due >= filters.due_from) && (!filters.due_to || (due && due <= filters.due_to)) && attention
      && (!term || [card.item, card.item_name, card.sales_order, names[card.project], card.project, ...card.workOrders.map((order) => order.name), ...card.progress.operations.map((job) => job.name)].some((value) => String(value || "").toLowerCase().includes(term)));
  }), [cards, filters, search, names]);
  const chosen = cards.find((card) => card.id === selected);
  const completed = filtered.filter((card) => card.progress.stage === "completed");
  const historyPages = Math.max(1, Math.ceil(completed.length / 10));
  const currentHistoryPage = Math.min(historyPage, historyPages);
  const visibleCompleted = showHistory ? completed.slice((currentHistoryPage - 1) * 10, currentHistoryPage * 10) : completed.slice(0, 10);
  const stockItems = JSON.stringify([...new Set([...visibleCompleted.map((card) => card.item), chosen?.progress.stage === "completed" ? chosen.item : null].filter(Boolean))].sort());
  useEffect(() => {
    const items = JSON.parse(stockItems);
    if (!items.length) return undefined;
    let active = true;
    get("method/erpnext_ui.finished_goods_board.get_item_stock", { items: stockItems })
      .then((response) => { if (active) { setStock(response.message || {}); setStockFailed(false); } })
      .catch(() => { if (active) { setStock({}); setStockFailed(true); } });
    return () => { active = false; };
  }, [stockItems, data]);
  const stockSummary = (card) => {
    if (stockFailed) return label("stockUnavailable");
    if (!Object.hasOwn(stock, card.item)) return label("stockLoading");
    const rows = stock[card.item];
    return rows.length ? rows.map((row) => `${row.warehouse}: ${row.actual_qty} ${card.uom}`).join(" · ") : label("noVisibleStock");
  };
  const deliverySummary = (card) => {
    if (!card.sales_order || card.ordered_qty == null || card.delivered_qty == null) return "";
    const delivered = Number(card.delivered_qty) || 0;
    const ordered = Number(card.ordered_qty) || 0;
    const status = delivered <= 0 ? "notDelivered" : ordered > 0 && delivered >= ordered ? "delivered" : "partDelivered";
    return `${label(status)} · ${delivered} / ${ordered} ${card.sales_uom || ""}`;
  };
  const renderCard = (card) => <Card key={card.id} size="sm" className="gap-0 rounded-lg py-0 shadow-soft ring-0"><CardContent className="space-y-1.5 p-2">
    <div className="flex min-w-0 items-start gap-2">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Package aria-hidden="true" className="size-4" /></span>
      <div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold leading-tight tracking-tight">{card.item_name || card.item}</p>
        {card.item_name && card.item_name !== card.item && <p className="mt-0.5 break-all text-xs text-muted-foreground">{card.item}</p>}
        <p className="mt-0.5 break-words text-xs text-muted-foreground">{[card.sales_order, names[card.project] || card.project].filter(Boolean).join(" · ") || label("standalone")}</p>
      </div>
    </div>
    <div className="space-y-1"><div className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs"><span className="text-muted-foreground">{label("visibleProduced")}</span><span className="font-semibold tabular-nums">{card.progress.produced} / {card.progress.required ?? "—"} {card.uom}</span></div>
      {card.progress.required && <Progress value={Math.min(100, 100 * card.progress.produced / card.progress.required)} aria-label={label("visibleProduced")} />}</div>
    {card.progress.stage === "completed" && <p className="break-words text-xs text-muted-foreground">{label("itemStock")}: {stockSummary(card)}</p>}
    {card.progress.stage === "completed" && deliverySummary(card) && <p className="text-xs text-muted-foreground">{deliverySummary(card)}</p>}
    <div className="flex flex-wrap items-center justify-between gap-1">{card.due_date ? <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><CalendarDays aria-hidden="true" className="size-3.5" />{label("due")}: {String(card.due_date).slice(0, 10)}</span> : <span />}
      <Button variant="link" size="sm" className="h-8 px-1" onClick={() => { setShowHistory(false); setSelected(card.id); }}>{label("details")}</Button></div>
  </CardContent></Card>;
  return <>
    <h1 className="sr-only">{label("title")}</h1>
    <ListLayout bodyClassName="pt-3" contentMode="kanban" fillContent topBorder={false} loading={loading} error={error} onRetry={load} isEmpty={!filtered.length}
      emptyTitle={label("empty")} emptyDescription={label("emptyHelp")}
      topActions={<div className="w-full"><ActionBar hideActionRow onSearch={setSearch} resultCount={filtered.length} filterConfig={filterConfig} selectedFilters={filters} {...filterHandlers}
        onApplyFilters={(next) => { filterHandlers.onApplyFilters(next); if (stages.includes(next.stage)) setMobileStage(next.stage); }} /></div>}
      cards={<div className="space-y-2 px-2 lg:flex lg:h-full lg:min-h-0 lg:flex-col lg:space-y-0">
        <div role="group" aria-label={label("status")} className="grid grid-cols-3 gap-1 lg:hidden">
          {stages.map((stage) => <Button key={stage} type="button" variant={mobileStage === stage ? "secondary" : "ghost"} aria-pressed={mobileStage === stage}
            className="h-auto min-h-11 min-w-0 flex-wrap gap-1 whitespace-normal px-1.5 py-1 text-xs" onClick={() => setMobileStage(stage)}>
            <span className="break-words">{label(stage)}</span><span className="text-muted-foreground tabular-nums">{filtered.filter((card) => card.progress.stage === stage).length}</span>
          </Button>)}
        </div>
        <div className="grid items-start gap-2 lg:min-h-0 lg:flex-1 lg:grid-cols-3 lg:items-stretch">
          {stages.map((stage) => {
            const items = filtered.filter((card) => card.progress.stage === stage);
            const shown = stage === "completed" ? items.slice(0, 10) : items;
            const tone = stageAppearance[stage];
            return <section key={stage} aria-label={label(stage)} className={`${mobileStage === stage ? "flex" : "hidden"} min-w-0 flex-col rounded-t-lg bg-[#EAECEF] px-2 dark:bg-muted/60 lg:flex lg:min-h-0`}>
              <div className="flex min-h-8 shrink-0 items-center gap-2 px-1">
                <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${statusDotClass(tone)}`} />
                <h2 className={`min-w-0 flex-1 truncate ${EYEBROW_CLASS}`} title={label(stage)}>{label(stage)}</h2>
                <span className="min-w-5 rounded-full bg-card/70 px-1.5 text-center text-xs font-medium tabular-nums text-muted-foreground">{items.length}</span>
              </div>
              {stage === "pending" ? <div className="flex flex-col gap-3 lg:min-h-0 lg:flex-1">
                {items.length === 0 && <p className="px-1 py-2 text-xs text-muted-foreground">{label("noItems")}</p>}
                {["unplanned", "draft", "ready", "unknownPlanning"].map((substage) => {
                  const subset = shown.filter((card) => card.planningStage === substage);
                  if (!subset.length) return null;
                  return <Collapsible key={substage} defaultOpen className="flex flex-col lg:min-h-0 data-[state=open]:lg:flex-1">
                    <h3><CollapsibleTrigger asChild><Button variant="ghost" className="group h-8 w-full justify-start gap-2 rounded-none bg-transparent px-1 text-start text-xs font-semibold text-muted-foreground no-underline hover:bg-transparent aria-expanded:bg-transparent dark:hover:bg-transparent">
                      <ChevronDown className="size-3.5 shrink-0 motion-safe:transition-transform group-data-[state=closed]:-rotate-90 rtl:group-data-[state=closed]:rotate-90" />
                      <span className="min-w-0 truncate underline underline-offset-2" title={label(substage)}>{label(substage)}</span><span className="text-xs font-normal tabular-nums">{subset.length}</span>
                    </Button></CollapsibleTrigger></h3>
                    <CollapsibleContent role="region" aria-label={label(substage)} tabIndex={0} className="max-h-48 space-y-2 overflow-y-auto focus-visible:outline-2 focus-visible:outline-ring lg:max-h-none lg:min-h-0 lg:flex-1">
                      {subset.map(renderCard)}
                    </CollapsibleContent>
                  </Collapsible>;
                })}</div> : <div role="region" aria-label={label(stage)} tabIndex={0} className="max-h-[65vh] space-y-2 overflow-y-auto focus-visible:outline-2 focus-visible:outline-ring lg:max-h-none lg:min-h-0 lg:flex-1">
                  {items.length === 0 && <p className="px-1 py-2 text-xs text-muted-foreground">{label("noItems")}</p>}{shown.map(renderCard)}
                </div>}
              {stage === "completed" && items.length > 10 && <Button variant="outline" size="sm" onClick={() => { setHistoryPage(1); setShowHistory(true); }}>{label("viewAll")} ({items.length})</Button>}
            </section>;
          })}
        </div>
      </div>} />
    <AppModal show={!!chosen} onClose={() => setSelected(null)} title={chosen?.item_name || chosen?.item || label("details")}>
      {chosen && <div className="space-y-4 text-sm">
        <p className="text-muted-foreground">{label("quantityNote")}</p>
        <p>{label("visibleProduced")}: {chosen.progress.produced} / {chosen.progress.required ?? "—"} {chosen.uom}</p>
        <p>{label("salesOrder")}: {chosen.sales_order || "—"} · {label("project")}: {names[chosen.project] || chosen.project || "—"}</p>
        {chosen.progress.stage === "completed" && <p>{label("itemStock")}: {stockSummary(chosen)}</p>}
        {deliverySummary(chosen) && <p>{deliverySummary(chosen)}</p>}
        {chosen.plans.length > 0 && <p>{label("plans")}: {chosen.plans.map((plan) => plan.name).join(", ")}</p>}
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
    <AppModal show={showHistory} onClose={() => setShowHistory(false)} title={label("completedHistory")}>
      <div className="space-y-2">{visibleCompleted.map(renderCard)}<Pagination currentPage={currentHistoryPage} totalPages={historyPages} onPageChange={setHistoryPage} totalItems={completed.length} pageSize={10} showRange /></div>
    </AppModal>
  </>;
}
