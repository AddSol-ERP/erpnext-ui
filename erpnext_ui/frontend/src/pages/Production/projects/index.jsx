import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { get, post } from "../../../services/api";
import { saveDocument } from "../../../lib/docTransition";
import { useHeader } from "../../../context/HeaderContext";
import { ArrowLeft, ArrowRight, CalendarRange, ClipboardList, RefreshCcw, Save, ShoppingCart } from "lucide-react";
import DashboardShell from "../../../components/dashboard/DashboardShell";
import { Spinner } from "@/components/ui/spinner";
import FormStepper from "../../../components/FormStepper";
import FormSelect from "../../../components/FormSelect";
import { FormField } from "../../../components/FormField";
import GenericFormPage from "../../../components/GenericForm";
import AppModal from "../../../components/AppModal";
import { Button } from "@/components/ui/button";
import PlanningContent from "./PlanningContent";
import DirectPlanningForm from "./DirectPlanningForm";
import PlanningReviewDialog from "./PlanningReviewDialog";
import OperationPlanDetails from "./OperationPlanDetails";
import { mergeWarehouseDefaults } from "./bomDraft";
import JobCardPreviewModal from "../job-cards/JobCardPreviewModal";
import { canSaveAndSubmitPlan, submitSavedPlan } from "./submitPlan";

const STEP_KEYS = ["plans", "orders", "timeline"];

export default function Projects() {
  const { project } = useParams();
  return <Workspace key={project || "picker"} project={project} />;
}
function Workspace({ project }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setHeader } = useHeader();
  const [params, setParams] = useSearchParams();
  const step = ["setup", "materials"].includes(params.get("step")) ? "plans" : STEP_KEYS.includes(params.get("step")) ? params.get("step") : "plans";
  const stepIndex = STEP_KEYS.indexOf(step);
  const legacyBom = params.get("step") === "bom" ? params.get("bom") : null;
  useEffect(() => { if (legacyBom) navigate(`/projects/BOM/${encodeURIComponent(legacyBom)}`, { replace: true }); }, [legacyBom, navigate]);
  const selectStep = useCallback((value) => setParams((previous) => {
    const next = new URLSearchParams(previous);
    next.set("step", value);
    next.delete("bom");
    next.delete("detail");
    return next;
  }), [setParams]);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [canSubmitPlan, setCanSubmitPlan] = useState(null);
  useEffect(() => {
    let active = true;
    canSaveAndSubmitPlan().then((allowed) => { if (active) setCanSubmitPlan(allowed); }).catch(() => { if (active) setCanSubmitPlan(false); });
    return () => { active = false; };
  }, []);
  const [source, setSource] = useState("BOM");
  const [sourceName, setSourceName] = useState("");
  const [qty, setQty] = useState(1);
  const [requestItem, setRequestItem] = useState("");
  const [requestItems, setRequestItems] = useState([]);
  const [requestLoading, setRequestLoading] = useState(false);
  const selectedRequestItem = requestItems.find((row) => row.name === requestItem);
  const validRequestItem = !!selectedRequestItem && Number.isFinite(Number(qty)) && Number(qty) > 0 && Number(qty) <= selectedRequestItem.pending;
  useEffect(() => {
    if (source !== "Material Request" || !sourceName) return;
    let active = true;
    get(`resource/Material%20Request/${encodeURIComponent(sourceName)}`).then((response) => {
      if (!active) return;
      setRequestItems((response.data.items || []).filter((row) => row.project === project).map((row) => ({
        ...row, pending: (Number(row.qty) - Number(row.ordered_qty || 0)) * Number(row.conversion_factor || 1),
      })).filter((row) => row.pending > 0));
    }).catch((e) => { if (active) { setRequestItems([]); setError(e.message); } }).finally(() => { if (active) setRequestLoading(false); });
    return () => { active = false; };
  }, [source, sourceName, project]);
  const [bomItems, setBomItems] = useState([{ bom: "", qty: 1 }]);
  const [pendingItems, setPendingItems] = useState([]);
  const [salesLine, setSalesLine] = useState("");
  const [schedules, setSchedules] = useState([]);
  const [scheduleError, setScheduleError] = useState("");
  const [schedulesLoaded, setSchedulesLoaded] = useState(false);
  const [operationSource, setOperationSource] = useState("Operation Plan");
  const scheduleName = params.get("operation_plan") || "";
  const [fromOperationPlan] = useState(Boolean(scheduleName));
  const [showOperationPlan, setShowOperationPlan] = useState(false);
  const [entry, setEntry] = useState(scheduleName ? "schedule" : "");
  const [directItemSelected, setDirectItemSelected] = useState(false);
  const scheduleRefreshKey = `${step}:${params.get("plan") || ""}`;
  const schedule = schedules.find((row) => row.name === scheduleName);
  const scheduleRow = schedule?.row;
  const schedulePending = schedule?.pending_qty;
  useEffect(() => {
    let active = true;
    get("method/erpnext_ui.operation_planning.get_project_production_schedules", { project })
      .then((response) => { if (active) { setSchedules(response.message || []); setScheduleError(""); } })
      .catch((e) => { if (active) { setSchedules([]); setScheduleError(e.message); } })
      .finally(() => { if (active) setSchedulesLoaded(true); });
    return () => { active = false; };
  }, [project, scheduleRefreshKey]);
  const selectedSalesLine = pendingItems.find((row) => row.row === salesLine);
  const selectedBom = data?.boms?.find((row) => row.name === bomItems[0]?.bom);
  const validBomItems = bomItems.length === 1 && bomItems.every((row) => row.bom && Number.isFinite(Number(row.qty)) && Number(row.qty) > 0) && !!selectedSalesLine && selectedSalesLine.item_code === selectedBom?.item && Number(bomItems[0].qty) <= Number(selectedSalesLine.pending_qty);
  const itemValid = entry === "request" ? validRequestItem : !!selectedSalesLine && Number(bomItems[0].qty) > 0 && Number(bomItems[0].qty) <= Number(selectedSalesLine.pending_qty);
  useEffect(() => {
    if (!project || data?.planning_mode !== "BOM-based") return;
    let active = true;
    get("method/erpnext_ui.api.get_project_pending_production_items", { project })
      .then((res) => { if (active) setPendingItems(res.message || []); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [project, data?.planning_mode]);
  const [start, setStart] = useState("");
  const [warehouses, setWarehouses] = useState({ source: "", wip: "", fg: "" });
  const detailsValid = !!start && !!warehouses.source && !!warehouses.fg && (!schedule || (!!warehouses.wip && warehouses.wip !== warehouses.source && warehouses.wip !== warehouses.fg));
  const [preview, setPreview] = useState(null);
  const [draftReview, setDraftReview] = useState(null);
  const [creationReview, setCreationReview] = useState(null);
  const planDraftRef = useRef(null);
  const [job, setJob] = useState(null);
  const [planDirty, setPlanDirty] = useState(false);
  const [planRevision, setPlanRevision] = useState(0);
  const [workOrderRevision, setWorkOrderRevision] = useState(0);
  const selectedPlan = step === "plans" ? params.get("plan") : null;
  const planWorkOrders = step === "orders" && params.get("plan") ? (data?.work_orders || []).filter((order) => order.production_plan === params.get("plan")) : [];
  const selectedWorkOrder = step === "orders" ? params.get("work_order") || (planWorkOrders.length === 1 && Number(planWorkOrders[0].docstatus) === 0 ? planWorkOrders[0].name : null) : null;
  const canResumePlan = selectedPlan && data?.plans.some((plan) => plan.name === selectedPlan);
  const canResumeWorkOrder = selectedWorkOrder && data?.work_orders.some((order) => order.name === selectedWorkOrder && (!params.get("plan") || order.production_plan === params.get("plan")));
  const currentWorkOrder = data?.work_orders.find((order) => order.name === selectedWorkOrder);
  const switchableOrders = currentWorkOrder?.production_plan ? (data?.work_orders || []).filter((order) => order.production_plan === currentWorkOrder.production_plan) : [];
  const resumeOrders = (name) => setParams((previous) => { const next = new URLSearchParams(previous); next.set("step", "orders"); next.set("plan", name); next.delete("work_order"); return next; });
  const resumeWorkOrder = (name, plan) => setParams((previous) => { const next = new URLSearchParams(previous); next.set("step", "orders"); next.set("work_order", name); if (plan) next.set("plan", plan); else next.delete("plan"); return next; });
  const closeWorkOrder = () => setParams((previous) => { const next = new URLSearchParams(previous); next.delete("work_order"); return next; });
  const closePlan = () => setParams((previous) => { const next = new URLSearchParams(previous); next.delete("plan"); next.delete("detail"); return next; });
  const revision = useRef(0);
  const warehousePlan = useRef(null);
  useEffect(() => {
    if (step !== "orders" || !data) return;
    const candidatePlans = data.plans.filter((plan) => Number(plan.docstatus) === 1 && !data.work_orders.some((order) => order.production_plan === plan.name));
    const plan = params.get("plan") ? candidatePlans.find((row) => row.name === params.get("plan")) : candidatePlans.length === 1 ? candidatePlans[0] : null;
    if (!plan || warehousePlan.current === plan.name) return;
    const switchingPlan = warehousePlan.current !== null;
    warehousePlan.current = plan.name;
    const fg = [...new Set((plan.po_items || []).map((row) => row.warehouse).filter(Boolean))];
    // Draft plans retain the source and finished-goods warehouses, but not WIP.
    setWarehouses((current) => ({ ...current, source: plan.for_warehouse || "", wip: switchingPlan ? "" : current.wip, fg: fg.length === 1 ? fg[0] : "" }));
  }, [step, data, params]);
  const load = useCallback(async () => {
    if (!project) return;
    const res = await get("method/erpnext_ui.api.get_project_manufacturing", { project });
    setData(res.message);
    return res.message;
  }, [project]);
  useEffect(() => {
    let active = true;
    if (project) get("method/erpnext_ui.api.get_project_manufacturing", { project })
      .then((res) => {
        if (active) {
          setData(res.message);
          setWarehouses((current) => mergeWarehouseDefaults(current, res.message?.warehouse_defaults));
        }
      })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [project]);
  const run = useCallback(async (fn) => {
    setBusy(true); setError("");
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }, []);
  const invalidate = () => { revision.current += 1; setPreview(null); planDraftRef.current = null; };
  const changePlanningStart = () => {
    invalidate();
    setEntry("");
    setDirectItemSelected(false);
    setSalesLine("");
    setBomItems([{ bom: "", qty: 1 }]);
    setParams((previous) => { const next = new URLSearchParams(previous); next.delete("operation_plan"); return next; });
  };
  const changeOperationSource = (value) => { revision.current += 1; setOperationSource(value); };
  useEffect(() => {
    if (!scheduleRow) return;
    // Synchronize the asynchronously loaded schedule with the draft inputs.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSource("BOM");
    setOperationSource("Operation Plan");
    setSalesLine(scheduleRow);
    setBomItems([{ bom: "", qty: schedulePending }]);
    revision.current += 1;
    setPreview(null);
    planDraftRef.current = null;
  }, [scheduleName, scheduleRow, schedulePending]);
  const buildPlan = useCallback(async () => {
    const version = revision.current;
    const res = await get("method/erpnext_ui.api.get_project_production_preview", { project, source,
      source_name: source === "BOM" ? bomItems[0]?.bom : sourceName, qty: source === "BOM" ? bomItems[0]?.qty : qty,
      bom_items: source === "BOM" ? JSON.stringify(bomItems) : undefined, request_item: source === "Material Request" ? requestItem : undefined,
      source_warehouse: warehouses.source, fg_warehouse: warehouses.fg, planned_start: start.replace("T", " ") });
    if (version !== revision.current) throw new Error(t("manufacturing.planInputsChanged"));
    if (source === "BOM") {
      const rows = res.message?.po_items;
      if (!Array.isArray(rows) || rows.length !== bomItems.length || bomItems.some((item) => !rows.some((row) => row.bom_no === item.bom && Number(row.planned_qty) === Number(item.qty)))) {
        throw new Error(t("manufacturing.previewBomMismatch"));
      }
      if (!selectedSalesLine || selectedSalesLine.item_code !== selectedBom?.item || Number(bomItems[0].qty) > Number(selectedSalesLine.pending_qty)) throw new Error(t("manufacturing.planInputsChanged"));
      res.message.sales_orders = [{ sales_order: selectedSalesLine.sales_order }];
      res.message.po_items[0].sales_order = selectedSalesLine.sales_order;
      res.message.po_items[0].sales_order_item = selectedSalesLine.row;
      if (schedule) {
        res.message.po_items[0].custom_operation_schedule_plan = schedule.name;
        res.message.po_items[0].custom_operation_source = operationSource;
      }
    }
    return res.message;
  }, [project, source, sourceName, requestItem, qty, bomItems, warehouses, start, t, selectedSalesLine, selectedBom, schedule, operationSource]);
  const reviewPlan = useCallback((detail) => run(async () => {
    const doc = planDraftRef.current || preview || await buildPlan();
    setDraftReview({ doc, detail, onDraftChange: (value) => { planDraftRef.current = value; } });
  }), [run, preview, buildPlan, setDraftReview]);
  const savePlan = useCallback((detail = null, submitAfterSave = false) => run(async () => {
    if (submitAfterSave && !await canSaveAndSubmitPlan()) throw new Error(t("productionPlanForm.saveSubmitUnavailable"));
    const plan = planDraftRef.current || preview || await buildPlan();
    if (schedule && plan.po_items?.[0]) plan.po_items[0].custom_operation_source = operationSource;
    const res = await saveDocument({ doctype: "Production Plan", doc: plan });
    if (!res.data?.name) throw new Error(t("manufacturing.planSaveMissingName"));
    setData((current) => current ? { ...current, plans: [res.data, ...current.plans.filter((plan) => plan.name !== res.data.name)] } : current);
    setPreview(null);
    setParams((previous) => { const next = new URLSearchParams(previous); next.set("step", "plans"); next.set("plan", res.data.name); next.delete("work_order"); if (detail) next.set("detail", detail); else next.delete("detail"); return next; });
    if (submitAfterSave) {
      try { await submitSavedPlan(res.data.name); }
      catch (e) { throw new Error(t("productionPlanForm.savedSubmitFailed", { name: res.data.name, error: e.message })); }
      if (schedule) {
        try {
          const response = await post("method/erpnext_ui.api.create_project_work_orders", { plan: res.data.name, source_warehouse: warehouses.source, wip_warehouse: warehouses.wip, fg_warehouse: warehouses.fg });
          await load();
          setParams((previous) => { const next = new URLSearchParams(previous); next.set("step", "orders"); next.set("plan", res.data.name); if (Array.isArray(response.message) && response.message.length === 1) next.set("work_order", response.message[0]); else next.delete("work_order"); return next; });
          return;
        } catch (e) {
          await load();
          throw new Error(t("manufacturing.planSavedOrderFailed", { defaultValue: "Production Plan {{name}} was submitted, but Work Order creation failed: {{error}}", name: res.data.name, error: e.message }));
        }
      }
    }
    await load();
  }), [run, preview, buildPlan, load, setParams, t, schedule, warehouses, operationSource]);
  useEffect(() => {
    setHeader({ title: t("projects.planning"), subtitle: data ? `${data.project.project_name} · ${data.project.company}` : project, breadcrumbs: [
      { label: t("projects.title"), path: "/projects" },
      { label: data?.project.project_name || project, path: `/projects/view/${encodeURIComponent(project)}` },
      { label: t("projects.planning") },
    ], actions: [
      { label: t("projects.backToProject"), icon: ArrowLeft, variant: "btn-outline-secondary", disabled: busy || planDirty, onClick: () => navigate(`/projects/view/${encodeURIComponent(project)}`) },
      { label: t("common.refresh"), icon: RefreshCcw, variant: "btn-outline-secondary", disabled: busy || planDirty || !data, onClick: () => run(load) },

    ] });
    return () => setHeader({});
  }, [setHeader, t, data, project, busy, planDirty, navigate, run, load, preview, source, sourceName, validBomItems, validRequestItem, start, warehouses, savePlan, step, selectedPlan]);
  const createOrders = (plan) => run(async () => {
    const response = await post("method/erpnext_ui.api.create_project_work_orders", { plan: plan.name, source_warehouse: warehouses.source, wip_warehouse: warehouses.wip, fg_warehouse: warehouses.fg });
    await load();
    if (Array.isArray(response.message) && response.message.length === 1) resumeWorkOrder(response.message[0], plan.name);
    else resumeOrders(plan.name);
  });
  const openWorkOrderReview = (wo, transfer = false) => navigate(`/projects/view/${encodeURIComponent(project)}/work-order/${encodeURIComponent(wo.name)}/review${transfer ? "?transfer=1" : ""}`);
  return <DashboardShell>
    {error && <div role="alert" className="border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div>}
    {!data && !error && <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Spinner />{t("common.loading")}</div>}
    {data && <div className="bg-card ring-1 ring-foreground/10">
      <FormStepper steps={STEP_KEYS.map((key) => ({ id: key, label: t(`manufacturing.steps.${key}`) }))} current={stepIndex} maxReached={step === "plans" && !selectedPlan ? 0 : selectedPlan && Number(data.plans.find((plan) => plan.name === selectedPlan)?.docstatus) !== 1 ? stepIndex : STEP_KEYS.length - 1}
        className="px-2 pt-2 sm:px-3 [&_button]:gap-1 [&_button]:pb-1.5 [&_button>span:first-child>span]:size-7"
        onSelect={busy || planDirty ? undefined : (index) => selectStep(STEP_KEYS[index])} />
      <div className="space-y-5 p-3 sm:p-5">
      {step === "plans" && !selectedPlan && !fromOperationPlan && !schedule && !(entry === "sales" && (data.planning_mode === "Direct planning" ? directItemSelected : selectedSalesLine)) && <div className="space-y-3 border-b border-border/60 pb-4">
        {!fromOperationPlan && <div className="space-y-4">
          <h2 className="text-center text-base font-semibold sm:text-lg">{t("manufacturing.choosePlanningStart", { defaultValue: "How would you like to start?" })}</h2>
          <div className={`mx-auto grid max-w-3xl grid-cols-2 gap-3 ${data.planning_mode === "BOM-based" ? "sm:grid-cols-3" : "sm:max-w-xl"}`}>{[["schedule", t("manufacturing.fromOperationPlan", { defaultValue: "Operation Plan" }), <CalendarRange className="size-5 text-primary" />, t("manufacturing.fromOperationPlanHelp", { defaultValue: "Use a planned operation schedule" })], ["sales", t("manufacturing.fromSalesItem", { defaultValue: "Sales Order item" }), <ShoppingCart className="size-5 text-primary" />, t("manufacturing.fromSalesItemHelp", { defaultValue: "Choose an item from a Sales Order" })], ...(data.planning_mode === "BOM-based" ? [["request", t("manufacturing.sources.Material Request"), <ClipboardList className="size-5 text-primary" />, t("manufacturing.fromMaterialRequestHelp", { defaultValue: "Plan from a Material Request" })]] : [])].map(([value, label, icon, help]) => <Button key={value} type="button" variant="outline" aria-pressed={entry === value} className={`h-auto min-h-24 min-w-0 flex-col gap-2 whitespace-normal px-3 py-3 text-center ${entry === value ? "border-primary bg-primary/10 text-foreground" : "bg-card"}`} onClick={() => { if (value === entry) return; invalidate(); setEntry(value); setDirectItemSelected(false); setSource(value === "request" ? "Material Request" : "BOM"); setSourceName(""); setRequestItem(""); setSalesLine(""); setBomItems([{ bom: "", qty: 1 }]); setParams((previous) => { const next = new URLSearchParams(previous); next.delete("operation_plan"); return next; }); }}>{icon}<span className="text-sm font-semibold">{label}</span><span className="text-xs font-normal leading-snug text-muted-foreground">{help}</span></Button>)}</div>
          {entry === "schedule" && <FormField label={t("manufacturing.pendingOperationPlans", { defaultValue: "Pending Operation Plans" })}><FormSelect value={scheduleName} disabled={busy || !schedulesLoaded} placeholder={t("manufacturing.selectOperationPlan", { defaultValue: "Select an operation plan" })} options={schedules.map((row) => ({ value: row.name, label: `${row.name} · ${row.item_code} · ${row.item_name || ""} · ${row.sales_order} · ${row.row} · ${row.pending_qty} ${row.stock_uom || ""}` }))} onChange={(value) => { invalidate(); setParams((previous) => { const next = new URLSearchParams(previous); if (value) next.set("operation_plan", value); else next.delete("operation_plan"); return next; }); }} /></FormField>}
          {entry === "schedule" && schedulesLoaded && !scheduleError && !schedules.length && <p className="text-xs text-muted-foreground">{t("manufacturing.noPendingOperationPlans", { defaultValue: "No operation plans are available for a new Production Plan." })}</p>}
          {entry === "schedule" && scheduleError && <p role="alert" className="text-sm text-destructive">{scheduleError}</p>}
          {entry === "schedule" && schedulesLoaded && scheduleName && !schedule && <p role="alert" className="text-sm text-destructive">{t("manufacturing.operationPlanNotEligible", { defaultValue: "This operation plan is unavailable, has no pending quantity, already has an active Production Plan, or you do not have access to it." })}</p>}
        </div>}
      </div>}
      {step === "plans" && !selectedPlan && fromOperationPlan && schedulesLoaded && !schedule && <p role="alert" className="text-sm text-destructive">{scheduleError || t("manufacturing.operationPlanNotEligible", { defaultValue: "This operation plan is unavailable, has no pending quantity, already has an active Production Plan, or you do not have access to it." })}</p>}
      {step === "orders" && selectedWorkOrder ? canResumeWorkOrder ? <><GenericFormPage key={`order-${selectedWorkOrder}-${workOrderRevision}`} embedded={{ doctype: "Work Order", name: selectedWorkOrder, onDirtyChange: setPlanDirty, onClose: closeWorkOrder,
        header: <div className="flex min-w-0 flex-wrap items-center gap-2">{switchableOrders.length > 1 ? <div className="w-full sm:w-72"><FormSelect value={selectedWorkOrder} aria-label={t("manufacturing.switchWorkOrder")} disabled={busy || planDirty} options={switchableOrders.map((order) => ({ value: order.name, label: `${order.name} · ${order.qty ?? "—"} · ${order.status || "—"}` }))} onChange={(name) => resumeWorkOrder(name, currentWorkOrder.production_plan)} /></div> : <span className="text-xs text-muted-foreground">{selectedWorkOrder}</span>}{planDirty && switchableOrders.length > 1 && <span className="text-xs text-muted-foreground">{t("manufacturing.saveBeforeSwitch")}</span>}</div>,
        onSaved: () => run(async () => { await load(); setWorkOrderRevision((value) => value + 1); }),
        onSubmitted: (name) => run(async () => {
          const response = await get(`resource/Work%20Order/${encodeURIComponent(name)}`);
          await load();
          if (Number(response.data.docstatus) === 1) selectStep("timeline");
          else setWorkOrderRevision((value) => value + 1);
        }),
      }} /></> : <p role="alert" className="text-sm text-destructive">{t("manufacturing.orderUnavailable")}</p> : step === "plans" && selectedPlan ? canResumePlan ? <><GenericFormPage key={`plan-${selectedPlan}-${planRevision}`} embedded={{ doctype: "Production Plan", name: selectedPlan, onDirtyChange: setPlanDirty, onClose: closePlan, onNext: () => selectStep("orders"), initialPlanDialog: params.get("detail"),
        header: <span className="text-xs text-muted-foreground">{selectedPlan}</span>,
        onSaved: () => run(async () => { await load(); setParams((previous) => { const next = new URLSearchParams(previous); next.delete("detail"); return next; }); setPlanRevision((value) => value + 1); }),
        onSubmitted: () => run(async () => { await load(); setParams((previous) => { const next = new URLSearchParams(previous); next.delete("detail"); return next; }); setPlanRevision((value) => value + 1); }),
      }} /></> : <p role="alert" className="text-sm text-destructive">{t("manufacturing.planUnavailable")}</p> : step === "plans" && data.planning_mode === "Direct planning" ? <DirectPlanningForm key={entry} project={project} data={data} schedule={schedule} visible={!!entry && (entry !== "schedule" || !!schedule)} operationSource={operationSource} onOperationSourceChange={changeOperationSource} onViewPlan={() => setShowOperationPlan(true)} onChangeStart={!fromOperationPlan && (schedule || (entry === "sales" && directItemSelected)) ? changePlanningStart : undefined} onItemSelected={(line) => {
        setDirectItemSelected(true);
        const match = schedules.find(plan => plan.row === line.row && plan.sales_order === line.sales_order);
        if (match) setParams(previous => {
          const next = new URLSearchParams(previous);
          next.set("operation_plan", match.name);
          return next;
        });
      }} schedulesLoading={!schedulesLoaded} scheduleError={scheduleError} scheduleUnavailable={Boolean(scheduleName && !schedule)} warehouses={warehouses} canSubmit={canSubmitPlan} reviewingDetails={Boolean(draftReview)} onWarehouse={(key, value) => setWarehouses((old) => ({ ...old, [key]: value }))} onReview={setDraftReview} onCreated={async (name, detail, warning, orders) => { await load(); setError(warning || ""); setParams((previous) => { const next = new URLSearchParams(previous); next.set("step", orders ? "orders" : "plans"); next.set("plan", name); if (orders?.length === 1) next.set("work_order", orders[0]); else next.delete("work_order"); if (detail) next.set("detail", detail); else next.delete("detail"); return next; }); }} /> : <PlanningContent step={step} data={data} visible={!!entry && (entry !== "schedule" || !!schedule)} itemValid={itemValid} bomValid={validBomItems} detailsValid={detailsValid} entry={entry} schedule={schedule} onViewPlan={() => setShowOperationPlan(true)} onChangeStart={!fromOperationPlan && (schedule || (entry === "sales" && selectedSalesLine)) ? changePlanningStart : undefined} operationSource={operationSource} source={source} sourceName={sourceName} qty={qty} start={start} warehouses={warehouses} preview={preview} busy={busy}
      onSource={(value) => { invalidate(); setSource(value); setSourceName(""); setRequestItem(""); setRequestItems([]); setRequestLoading(false); setQty(1); }}
      onSourceName={(value) => { invalidate(); setSourceName(value); setRequestItem(""); setRequestItems([]); setRequestLoading(!!value); }}
      requestItems={requestItems} requestItem={requestItem} requestLoading={requestLoading}
      onRequestItem={(value) => { invalidate(); setRequestItem(value); setQty(requestItems.find((row) => row.name === value)?.pending || ""); }}
      bomItems={bomItems} onBomItems={(rows) => { invalidate(); setBomItems(rows);  }}
      pendingItems={pendingItems} salesLine={salesLine} onSalesLine={(value) => { invalidate(); setSalesLine(value); setBomItems([{ bom: "", qty: pendingItems.find((item) => item.row === value)?.pending_qty ?? "" }]); }}
      canCreatePlan={!busy && (!scheduleName || !!schedule) && (source === "BOM" ? validBomItems : !!sourceName && validRequestItem) && !!start && !!warehouses.source && !!warehouses.fg && (!schedule || (!!warehouses.wip && warehouses.wip !== warehouses.source && warehouses.wip !== warehouses.fg))} onCreateDetails={reviewPlan}
      onQty={(value) => { invalidate(); setQty(value); }}
      onStart={(value) => { invalidate(); setStart(value); }}
      onWarehouse={(key, value) => { invalidate(); setWarehouses((old) => ({ ...old, [key]: value })); }}
      onResumeBom={(name) => navigate(`/projects/BOM/${encodeURIComponent(name)}`)}
      orderPlan={step === "orders" ? params.get("plan") : null} onAllOrders={closePlan}
      onResumeWorkOrder={resumeWorkOrder}
      onCreateBom={() => navigate(`/projects/view/${encodeURIComponent(project)}/bom/create`)} onCreateOrders={createOrders} onOrder={openWorkOrderReview} onJob={setJob} />
      }
      </div>
      {step === "plans" && !selectedPlan && data.planning_mode === "BOM-based" && !!entry && (entry !== "schedule" || !!schedule) && itemValid && (entry === "request" || validBomItems) && detailsValid && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/60 px-3 py-3">
        {canSubmitPlan && <Button size="sm" variant="outline" disabled={busy} onClick={() => setCreationReview({ submitAfterSave: false })}>{t("manufacturing.saveDraft", { defaultValue: "Save Draft" })}</Button>}
        <Button size="sm" disabled={busy || canSubmitPlan === null} onClick={() => setCreationReview({ submitAfterSave: Boolean(canSubmitPlan) })}>{schedule && canSubmitPlan ? t("manufacturing.createPlanAndOrder", { defaultValue: "Submit Plan and Create Work Order" }) : t(canSubmitPlan ? "productionPlanForm.saveAndSubmit" : "common.save")}<Save /></Button>
      </div>}
      {!selectedPlan && !selectedWorkOrder && step !== "plans" && <div className="flex items-center justify-between gap-2 border-t border-border/60 px-3 py-2">
        <Button size="sm" variant="outline" disabled={busy || stepIndex === 0} onClick={() => selectStep(STEP_KEYS[stepIndex - 1])}><ArrowLeft className="rtl:rotate-180" />{t("common.back")}</Button>
        <span className="text-xs tabular-nums text-muted-foreground">{t("common.stepOf", { current: stepIndex + 1, total: STEP_KEYS.length })}</span>
        <div className="flex flex-wrap justify-end gap-2">
          {step === "plans" && <Button size="sm" disabled={busy || canSubmitPlan === null || data.planning_mode !== "BOM-based" || (scheduleName && !schedule) || (schedule && (!warehouses.wip || warehouses.wip === warehouses.source || warehouses.wip === warehouses.fg)) || (!(source === "BOM" ? validBomItems : sourceName && validRequestItem) || !start || !warehouses.source || !warehouses.fg)} onClick={() => setCreationReview({ submitAfterSave: Boolean(canSubmitPlan) })}>{schedule && canSubmitPlan ? t("manufacturing.createPlanAndOrder", { defaultValue: "Submit Plan and Create Work Order" }) : t(canSubmitPlan ? "productionPlanForm.saveAndSubmit" : "common.save")}<Save /></Button>}
          {step !== "plans" && <Button size="sm" variant="outline" disabled={busy || stepIndex === STEP_KEYS.length - 1} onClick={() => selectStep(STEP_KEYS[stepIndex + 1])}>{t("common.next")}<ArrowRight className="rtl:rotate-180" /></Button>}
        </div>
      </div>}
    </div>}
    {job && <JobCardPreviewModal show doc={job} onClose={() => setJob(null)} onSuccess={() => run(load)} />}
    <AppModal show={showOperationPlan} onClose={() => setShowOperationPlan(false)} title={t("manufacturing.viewOperationPlanning", { defaultValue: "View Operation Planning" })} width="xl" bodyClassName="px-4 py-4 sm:px-5">{schedule && <OperationPlanDetails schedule={schedule} projectName={data?.project?.project_name || project} scrollable />}</AppModal>
    <PlanningReviewDialog show={Boolean(creationReview) && !draftReview} onClose={() => setCreationReview(null)} onConfirm={() => { const submit = Boolean(creationReview?.submitAfterSave); setCreationReview(null); savePlan(null, submit); }} onCheck={(detail) => reviewPlan(detail)} saving={busy} submitAfterSave={creationReview?.submitAfterSave} schedule={schedule} onViewPlan={() => setShowOperationPlan(true)} operationSource={operationSource} onOperationSourceChange={changeOperationSource} showOperationSource={data?.planning_mode === "BOM-based" && Boolean(schedule)} entries={[
      { id: "materials", label: t("productionPlanForm.materials"), populated: preview ? (preview.mr_items || []).length > 0 : undefined },
      { id: "materialOptions", label: t("productionPlanForm.materialOptions") },
      { id: "subassemblies", label: t("productionPlanForm.subassemblies"), populated: preview ? (preview.sub_assembly_items || []).length > 0 : undefined },
      { id: "additional", label: t("productionPlanForm.additional") },
    ]} />
    <AppModal show={Boolean(draftReview)} onClose={() => setDraftReview(null)} title={t("manufacturing.plan")} width="full" bodyClassName="overflow-hidden px-3 py-4" preventOutsideClose>
      {draftReview && <GenericFormPage key={draftReview.doc.po_items?.[0]?.sales_order_item || "plan-preview"} embedded={{ doctype: "Production Plan", name: "new", initialDoc: draftReview.doc,
        initialPlanDialog: draftReview.detail, saveDraft: draftReview.saveDraft, keepDraftOnClose: true, onDraftChange: draftReview.onDraftChange, onClose: () => setDraftReview(null),
        onSaved: async (saved) => { planDraftRef.current = null; setCreationReview(null); setDraftReview(null); await load(); setParams((previous) => { const next = new URLSearchParams(previous); next.set("step", "plans"); next.set("plan", saved.name); next.delete("detail"); return next; }); },
      }} />}
    </AppModal>
  </DashboardShell>;
}
