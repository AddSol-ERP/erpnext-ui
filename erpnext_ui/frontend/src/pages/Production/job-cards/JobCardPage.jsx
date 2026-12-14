import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ListChecks } from "lucide-react";
import { get } from "../../../services/api";
import { useHeader } from "../../../context/HeaderContext";
import RightDrawer from "../../../components/RightDrawer";
import { StatusBadge } from "../../../components/List/StatusBadge";
import { JOB_CARD_STATUS_UI } from "../actions";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { plainText } from "../../../lib/displayText";
import { jobCardPath, jobCardWorkOrderPath } from "./jobCardRoutes";
import { JobCardDetails } from "./JobCardPreviewModal";
import { formatProject, useProjectNames } from "../useProjectNames";

export default function JobCardPage() {
  const { name } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const { setHeader } = useHeader();
  const [result, setResult] = useState({ name: "", card: null, error: "" });
  const [switchResult, setSwitchResult] = useState({ workOrder: "", rows: [], error: "" });
  const [switchRevision, setSwitchRevision] = useState(0);
  const [order, setOrder] = useState(null);
  const [query, setQuery] = useState("");
  const [dirty, setDirty] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [jobActions, setJobActions] = useState([]);
  const card = result.name === name ? result.card : null;
  const projectNames = useProjectNames([card?.project]);
  const doc = useMemo(() => ({ name }), [name]);
  const workOrderPath = jobCardWorkOrderPath(card?.work_order, card?.project);
  const returnTo = location.state?.returnTo || workOrderPath;
  const confirmLeave = useCallback(() => !dirty || window.confirm(t("common.unsavedChangesClose")), [dirty, t]);
  const back = useCallback(() => { if (confirmLeave()) navigate(returnTo); }, [confirmLeave, navigate, returnTo]);
  const load = useCallback(async () => {
    try {
      const response = await get(`resource/Job Card/${encodeURIComponent(name)}`);
      setResult({ name, card: response.data, error: "" });
    } catch (error) { setResult({ name, card: null, error: error.message || t("production.loadFailed") }); }
  }, [name, t]);
  useEffect(() => {
    // Fetch the selected document when its route changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);
  useEffect(() => {
    if (!card?.work_order) return;
    let active = true;
    get(`resource/Work Order/${encodeURIComponent(card.work_order)}`)
      .then(response => { if (active) setOrder(response.data); })
      .catch(() => { if (active) setOrder(null); });
    return () => { active = false; };
  }, [card?.work_order]);
  useEffect(() => {
    if (!card?.work_order) return;
    let active = true;
    (async () => {
      try {
        const items = []; let batch;
        do {
          batch = (await get("resource/Job Card", { fields: JSON.stringify(["name", "operation", "workstation", "status"]), filters: JSON.stringify([["work_order", "=", card.work_order], ["docstatus", "!=", 2]]), order_by: "sequence_id asc, creation asc", limit_start: items.length, limit_page_length: 100 })).data || [];
          items.push(...batch);
        } while (batch.length === 100);
        if (active) setSwitchResult({ workOrder: card.work_order, rows: items, error: "" });
      } catch (error) { if (active) setSwitchResult({ workOrder: card.work_order, rows: [], error: error.message || t("production.loadFailed") }); }
    })();
    return () => { active = false; };
  }, [card?.work_order, switchRevision, t]);
  useEffect(() => {
    setHeader({ title: t("production.jobCardTitle", { name }), breadcrumbs: [
      { label: t("common.home"), path: "/" },
      ...(card?.project ? [{ label: formatProject(card.project, projectNames[card.project]), path: `/projects/view/${encodeURIComponent(card.project)}` }] : [{ label: t("nav.production"), path: "/production" }]),
      ...(card?.work_order ? [{ label: card.work_order, path: workOrderPath }] : []),
      { label: name },
    ], actions: [
      { label: t("common.back"), icon: ArrowLeft, variant: "btn-outline-secondary", onClick: back },
      ...(card?.work_order ? [{ label: t("production.switchJobCard"), icon: ListChecks, variant: "btn-outline-primary", onClick: () => setSwitchOpen(true) }] : []),
      ...jobActions,
    ] });
    return () => setHeader({});
  }, [setHeader, t, name, card?.project, card?.work_order, projectNames, workOrderPath, back, jobActions]);
  useEffect(() => {
    if (!dirty) return;
    const warn = event => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const go = path => { if (confirmLeave()) { setDirty(false); setSwitchOpen(false); navigate(path, { state: { returnTo } }); } };
  const selectCard = row => {
    if (row.name === name) { setSwitchOpen(false); return; }
    go(jobCardPath(row.name));
  };
  const switchLoading = !!card?.work_order && switchResult.workOrder !== card.work_order;
  const filtered = (switchLoading ? [] : switchResult.rows).filter(row => [row.name, row.operation, row.workstation, row.status].some(value => String(value || "").toLowerCase().includes(query.toLowerCase())));
  const statusUi = JOB_CARD_STATUS_UI[card?.status] || { labelKey: "production.statusUnknown", tone: "open" };
  return <main className="w-full space-y-3">
    <RightDrawer show={switchOpen} onClose={() => setSwitchOpen(false)} title={t("production.switchJobCard")} width="md">
      <div className="space-y-3">
        {card?.work_order && <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{t("production.workOrder")}: {card.work_order}</p>}
        <Input value={query} onChange={event => setQuery(event.target.value)} placeholder={t("production.searchJobCards")} aria-label={t("production.searchJobCards")} />
        <div className="divide-y divide-border border-y border-border">
          {filtered.map(row => {
            const ui = JOB_CARD_STATUS_UI[row.status] || { labelKey: "production.statusUnknown", tone: "open" };
            return <button type="button" key={row.name} onClick={() => selectCard(row)} className={`flex w-full items-start justify-between gap-3 px-2 py-3 text-start text-sm hover:bg-muted/50 ${row.name === name ? "bg-primary/5" : ""}`} aria-current={row.name === name ? "page" : undefined}>
              <span className="min-w-0 space-y-0.5"><span className="block font-medium [overflow-wrap:anywhere]">{row.operation || row.name}</span><span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{row.name}{row.workstation ? ` · ${row.workstation}` : ""}</span></span>
              <StatusBadge tone={ui.tone}>{t(ui.labelKey)}</StatusBadge>
            </button>;
          })}
        </div>
        {switchLoading && <p className="text-sm text-muted-foreground">{t("common.loading")}</p>}
        {!switchLoading && switchResult.error && <div role="alert" className="space-y-2 text-sm text-destructive"><p>{switchResult.error}</p><Button type="button" size="sm" variant="outline" onClick={() => setSwitchRevision(value => value + 1)}>{t("common.retry")}</Button></div>}
        {!switchLoading && !switchResult.error && !filtered.length && <p className="text-sm text-muted-foreground">{t("production.noJobCardsToSwitch")}</p>}
      </div>
    </RightDrawer>
    {result.name === name && result.error && <p role="alert" className="text-sm text-destructive">{result.error}</p>}
    {!card && !result.error && <p>{t("common.loading")}</p>}
    {card && <div className="rounded-none border border-border bg-card">
      <section className="min-w-0 space-y-3 border-b border-border px-3 py-3 sm:px-4">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
          <h1 className="min-w-0 flex-1 text-base font-semibold [overflow-wrap:anywhere]">{card.operation || name}<span className="block text-xs font-normal text-muted-foreground sm:inline sm:text-sm"> <span className="hidden sm:inline">· </span>{name}</span></h1>
          <StatusBadge className="shrink-0" tone={statusUi.tone}>{t(statusUi.labelKey)}</StatusBadge>
        </div>
        <dl className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div className="min-w-0"><dt className="text-xs text-muted-foreground">{t("production.workOrder")}</dt><dd className="min-w-0 [overflow-wrap:anywhere]"><button type="button" className="max-w-full text-start text-primary underline [overflow-wrap:anywhere]" onClick={() => go(workOrderPath)}>{card.work_order || "—"}</button></dd></div>
          <div className="min-w-0"><dt className="text-xs text-muted-foreground">{t("production.projectFilter")}</dt><dd className="[overflow-wrap:anywhere]">{formatProject(card.project, projectNames[card.project]) || "—"}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-muted-foreground">{t("manufacturing.productionItem")}</dt><dd className="[overflow-wrap:anywhere]">{card.production_item || "—"}{card.item_name && card.item_name !== card.production_item ? ` · ${card.item_name}` : ""}</dd></div>
          {card.workstation && <div className="min-w-0 [overflow-wrap:anywhere]">{t("production.workstation", { name: card.workstation })}</div>}
        </dl>
        <div className="space-y-1"><div className="flex flex-wrap items-baseline justify-between gap-1 text-xs"><span className="text-muted-foreground">{t("production.progress")}</span><span className="min-w-0 tabular-nums [overflow-wrap:anywhere]">{card.total_completed_qty || 0} / {card.for_quantity || 0} {order?.name === card.work_order ? order.stock_uom || "" : ""}</span></div>
          <Progress value={card.for_quantity ? Math.max(0, Math.min(100, (Number(card.total_completed_qty) || 0) / Number(card.for_quantity) * 100)) : 0} className="h-2" aria-label={t("production.progress")} />
        </div>
        {order?.name === card.work_order && plainText(order.description) && <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{plainText(order.description)}</p>}
        {order?.name === card.work_order && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{t("production.workOrder")}: {order.qty ?? "—"} {order.stock_uom || ""}{order.planned_start_date ? ` · ${order.planned_start_date}` : ""}{order.planned_end_date ? ` – ${order.planned_end_date}` : ""}</p>}
      </section>
      <div onInputCapture={() => setDirty(true)} onChangeCapture={() => setDirty(true)}><JobCardDetails key={name} page show doc={doc} focusRule={params.get("rule")} onClose={() => {}} onSuccess={() => { setDirty(false); load(); }} beforeNavigate={confirmLeave} onDiscard={() => setDirty(false)} onPageActionsChange={setJobActions} /></div>
    </div>}
  </main>;
}
