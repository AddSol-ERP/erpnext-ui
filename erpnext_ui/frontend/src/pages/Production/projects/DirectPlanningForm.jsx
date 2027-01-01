import { productionQuantityText } from "./productionQuantity";
import { normalizeOperationPreview } from "./operationSequence";
import OperationPlanningModal from "./OperationPlanningModal";
import OperationPlanDetails from "./OperationPlanDetails";
import DirectOperations from "./DirectOperations";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CalendarRange } from "lucide-react";
import { get, post } from "../../../services/api";
import FormSection from "../../../components/FormSection";
import { FormField } from "../../../components/FormField";
import SalesItemSearch from "../../Projects/bom/SalesItemSearch";
import PlanningWarehouseFields from "./PlanningWarehouseFields";
import PlanCreationActions from "./PlanCreationActions";
import { canSaveAndSubmitPlan, submitSavedPlan } from "./submitPlan";
import PlanningReviewDialog from "./PlanningReviewDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function DirectPlanningForm({ project, data, schedule, visible, operationSource, onOperationSourceChange, onChangeStart, onItemSelected, schedulesLoading, scheduleError, scheduleUnavailable, warehouses, onWarehouse, onCreated, onReview, canSubmit, reviewingDetails }) {
  const { t } = useTranslation();
  const [items, setItems] = useState([]);
  const [item, setItem] = useState("");
  const [qty, setQty] = useState("");
  const [start, setStart] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reviewAction, setReviewAction] = useState(null);
  const requestKey = useRef(null);
  const draftOptions = useRef(null);
  const selected = items.find((row) => row.row === item);
  const change = (setter) => (value) => { requestKey.current = null; draftOptions.current = null; setter(value); };
  useEffect(() => { requestKey.current = null; }, [operationSource]);
  useEffect(() => {
    let active = true;
    get("method/erpnext_ui.api.get_project_pending_production_items", { project })
      .then((response) => { if (active) setItems(response.message || []); })
      .catch((e) => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [project]);
  useEffect(() => {
    if (!schedule) return;
    requestKey.current = null;
    draftOptions.current = null;
    // Synchronize the asynchronously loaded schedule with the form.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setItem(schedule.row);
    setQty(schedule.pending_qty ?? "");
  }, [schedule]);
  const [preview, setPreview] = useState(null);
  const scheduleName = schedule?.name;
  const order = schedule?.sales_order;
  const line = schedule?.row;
  useEffect(() => {
    if (!scheduleName) return;
    let active = true;
    get("method/erpnext_ui.direct_planning.preview_direct_operations", {
      project, sales_order: order, sales_order_item: line, operation_plan: scheduleName, include_catalog: 1,
    }).then(response => {
      if (!active) return;
      const data = normalizeOperationPreview(response?.message);
      setPreview({ name: scheduleName, ...(data || { invalid: true }) });
    }).catch(e => { if (active) setPreview({ name: scheduleName, error: e.message }); });
    return () => { active = false; };
  }, [project, order, line, scheduleName]);
  const rows = preview?.name === scheduleName ? preview?.rows || [] : [];
  const incomplete = !!schedule && (!rows.length || rows.some(row => !row.operation || !row.workstation || !(Number(row.estimated_days) > 0)));
  const [showOperations, setShowOperations] = useState(false);
  const onViewPlan = () => setShowOperations(true);
  const closeOperations = () => setShowOperations(false);
  const operationEditor = schedule && <OperationPlanDetails schedule={schedule} productionQty={qty} projectName={data.project.project_name || project}
    renderOperations={renderDetails => <DirectOperations renderDetails={renderDetails} catalog={preview?.name === scheduleName ? preview.catalog || [] : []} canEditList={preview?.canEditList}
    rows={rows}
    error={preview?.name === scheduleName && (preview.invalid ? t("manufacturing.invalidPreview") : preview.error)}
    onChange={next => {
      requestKey.current = null;
      setPreview(previous => ({ ...previous, rows: next }));
    }}
  />} />;
  const createPlan = async (planOptions) => {
    if (incomplete) throw new Error(t("manufacturing.completeOperations", { defaultValue: "Complete workstation and time for each operation in the plan review." }));
    if (!requestKey.current) requestKey.current = crypto.randomUUID();
    const response = await post("method/erpnext_ui.direct_planning.create_direct_plan", {
      project, sales_order: selected.sales_order, sales_order_item: selected.row, quantity: qty,
      source_warehouse: warehouses.source, fg_warehouse: warehouses.fg, planned_start: start.replace("T", " "),
      request_key: requestKey.current, plan_options: planOptions || draftOptions.current ? JSON.stringify(planOptions || draftOptions.current) : undefined,
      operation_plan: schedule?.name,
      operation_rows: schedule ? JSON.stringify(rows.map(({ operation, custom_operation_head, sequence_id, workstation, estimated_days }) =>
        ({ operation, custom_operation_head, sequence_id, workstation, estimated_days: Number(estimated_days) }))) : undefined,
      operation_source: schedule ? "Operation Plan" : undefined,
    });
    if (!response.message?.name) throw new Error(t("manufacturing.planSaveMissingName"));
    return response.message;
  };
  const submit = async (submitAfterSave = false) => {
    if (busy || !selected) return;
    setBusy(true); setError("");
    try {
      if (submitAfterSave && !await canSaveAndSubmitPlan()) throw new Error(t("productionPlanForm.saveSubmitUnavailable"));
      const plan = await createPlan();
      if (submitAfterSave) {
        try { await submitSavedPlan(plan.name); }
        catch (e) { await onCreated(plan.name, null, t("productionPlanForm.savedSubmitFailed", { name: plan.name, error: e.message })); return; }
        if (schedule) {
          try {
            const orders = await post("method/erpnext_ui.api.create_project_work_orders", { plan: plan.name, source_warehouse: warehouses.source, wip_warehouse: warehouses.wip, fg_warehouse: warehouses.fg });
            await onCreated(plan.name, null, "", orders.message);
          } catch (e) {
            await onCreated(plan.name, null, t("manufacturing.planSavedOrderFailed", { defaultValue: "Production Plan {{name}} was submitted, but Work Order creation failed: {{error}}", name: plan.name, error: e.message }));
          }
          return;
        }
      }
      await onCreated(plan.name);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const validQty = Number.isFinite(Number(qty)) && Number(qty) > 0 && Number(qty) <= Number(selected?.pending_qty || 0);
  const canCreate = !busy && !scheduleUnavailable && !!selected && (!schedule || selected.row === schedule.row) && validQty && !!start && !!warehouses.source && !!warehouses.fg && (!schedule || (!!warehouses.wip && warehouses.wip !== warehouses.source && warehouses.wip !== warehouses.fg));
  const validItem = !!selected && (!schedule || selected.row === schedule.row) && validQty && !scheduleUnavailable;
  const review = (detail) => onReview({ detail, saveDraft: createPlan, onDraftChange: (doc) => { draftOptions.current = doc; }, doc: draftOptions.current || {
    doctype: "Production Plan", docstatus: 0, project, company: data.project.company,
    get_items_from: "Sales Order", for_warehouse: warehouses.source,
    sales_orders: [{ sales_order: selected.sales_order }],
    po_items: [{ item_code: selected.item_code, item_name: selected.item_name, description: selected.description,
      stock_uom: selected.stock_uom, planned_qty: Number(qty), planned_start_date: start.replace("T", " "),
      warehouse: warehouses.fg, sales_order: selected.sales_order, sales_order_item: selected.row }],
    mr_items: [], sub_assembly_items: [],
  } });
  return <div hidden={!visible}><FormSection title={<span className="flex flex-wrap items-baseline gap-x-2 gap-y-1"><span>{t("manufacturing.plan")}</span>{schedule && <span className="break-all text-xs font-normal text-muted-foreground">{schedule.name} · {schedule.sales_order}</span>}</span>} icon={CalendarRange} hoverable={false} action={canCreate || schedule || onChangeStart ? <PlanCreationActions disabled={!canCreate} onOpen={review} onViewPlan={schedule ? onViewPlan : undefined} onChangeStart={onChangeStart} /> : undefined} actionClassName="w-full justify-center md:w-auto md:justify-end" headerClassName="border-b border-border pb-2" className="overflow-visible bg-transparent p-0 ring-0 [&>div:first-child>div:first-child]:flex [&>div:first-child>div:first-child]:items-start [&>div:first-child>div:first-child]:gap-2">
    {scheduleError && <p role="alert" className="mb-3 text-sm text-destructive">{scheduleError}</p> }
    {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
    {<div className="grid gap-3 sm:grid-cols-2">
      <FormField label={t("manufacturing.productionItem")} required><SalesItemSearch rows={items} value={selected?.item_code || ""} selected={item} disabled={busy || loading || schedulesLoading || !!schedule} t={t} onSelect={(row) => { requestKey.current = null; draftOptions.current = null; setItem(row.row); setQty(row.pending_qty ?? ""); onItemSelected?.(row); }} />{schedule && <p className="break-all text-xs text-muted-foreground">{t("manufacturing.pendingSalesItem")}: {schedule.row}</p>}</FormField>
      <FormField label={selected ? `${t("manufacturing.qty")} (${selected.stock_uom})` : t("manufacturing.productionQuantity")} required>
        <Input type="number" min="0" step="any" value={qty} disabled={busy} onChange={(e) => change(setQty)(e.target.value)} />
        {selected && <div className="break-words text-xs text-muted-foreground">
          <p>{t("manufacturing.pendingProductionQuantity", { qty: selected.pending_qty, uom: selected.stock_uom })}</p>
          {selected.uom !== selected.stock_uom && validQty && <p dir="ltr">{productionQuantityText(selected, qty)}</p>}
        </div>}
      </FormField>
    </div>}
    {validItem && <div className="mt-4 space-y-4 border-t border-border/60 pt-4"><div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
      <FormField label={t("manufacturing.start")} required><Input type="datetime-local" value={start} disabled={busy} onChange={(e) => change(setStart)(e.target.value)} /></FormField>
      <PlanningWarehouseFields company={data.project.company} warehouses={warehouses} disabled={busy} requireWip={!!schedule} onChange={(key, value) => { requestKey.current = null; draftOptions.current = null; onWarehouse(key, value); }} />
    </div></div>}
    {!loading && !items.length && <p className="mt-3 text-sm text-muted-foreground">{t("bomCreation.noSalesItems")}</p>}
    {canCreate && <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-border/60 pt-3">{canSubmit && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setReviewAction({ submitAfterSave: false })}>{t("manufacturing.saveDraft", { defaultValue: "Save Draft" })}</Button>}<Button type="button" size="sm" disabled={canSubmit === null || busy} onClick={() => setReviewAction({ submitAfterSave: Boolean(canSubmit) })}>{schedule && canSubmit ? t("manufacturing.createPlanAndOrder", { defaultValue: "Submit Plan and Create Work Order" }) : t(canSubmit ? "productionPlanForm.saveAndSubmit" : "common.save")}</Button></div>}
    {schedule && showOperations && <OperationPlanningModal onClose={closeOperations}>
      {operationEditor}
    </OperationPlanningModal>}
    <PlanningReviewDialog incomplete={incomplete} show={Boolean(reviewAction) && !reviewingDetails && !showOperations} onClose={() => setReviewAction(null)} onConfirm={() => { const submitAfterSave = Boolean(reviewAction?.submitAfterSave); setReviewAction(null); submit(submitAfterSave); }} onCheck={review} saving={busy} submitAfterSave={reviewAction?.submitAfterSave} schedule={schedule} onViewPlan={onViewPlan} operationSource={operationSource} onOperationSourceChange={onOperationSourceChange} entries={[
      { id: "materials", label: t("productionPlanForm.materials") },
      { id: "materialOptions", label: t("productionPlanForm.materialOptions") },
      { id: "subassemblies", label: t("productionPlanForm.subassemblies") },
      { id: "additional", label: t("productionPlanForm.additional") },
    ]}>
      {operationEditor}
    </PlanningReviewDialog>
  </FormSection></div>;
}
