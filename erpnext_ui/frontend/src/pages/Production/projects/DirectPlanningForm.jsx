import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CalendarRange } from "lucide-react";
import { get, post } from "../../../services/api";
import FormSection from "../../../components/FormSection";
import { FormField } from "../../../components/FormField";
import SalesItemSearch from "../../Projects/bom/SalesItemSearch";
import PlanningWarehouseFields from "./PlanningWarehouseFields";
import PlanCreationActions from "./PlanCreationActions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function DirectPlanningForm({ project, data, warehouses, onWarehouse, onCreated, onReview }) {
  const { t } = useTranslation();
  const [items, setItems] = useState([]);
  const [item, setItem] = useState("");
  const [qty, setQty] = useState("");
  const [start, setStart] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const requestKey = useRef(null);
  const selected = items.find((row) => row.row === item);
  const change = (setter) => (value) => { requestKey.current = null; setter(value); };
  useEffect(() => {
    let active = true;
    get("method/erpnext_ui.api.get_project_pending_production_items", { project })
      .then((response) => { if (active) setItems(response.message || []); })
      .catch((e) => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [project]);
  const createPlan = async (planOptions) => {
    if (!requestKey.current) requestKey.current = crypto.randomUUID();
    const response = await post("method/erpnext_ui.direct_planning.create_direct_plan", {
      project, sales_order: selected.sales_order, sales_order_item: selected.row, quantity: qty,
      source_warehouse: warehouses.source, fg_warehouse: warehouses.fg, planned_start: start.replace("T", " "),
      request_key: requestKey.current, plan_options: planOptions ? JSON.stringify(planOptions) : undefined,
    });
    if (!response.message?.name) throw new Error(t("manufacturing.planSaveMissingName"));
    return response.message;
  };
  const submit = async () => {
    if (busy || !selected) return;
    setBusy(true); setError("");
    try {
      const plan = await createPlan();
      await onCreated(plan.name);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const validQty = Number.isFinite(Number(qty)) && Number(qty) > 0 && Number(qty) <= Number(selected?.pending_qty || 0);
  const canCreate = !busy && !!selected && validQty && !!start && !!warehouses.source && !!warehouses.fg;
  const review = (detail) => onReview({ detail, saveDraft: createPlan, doc: {
    doctype: "Production Plan", docstatus: 0, project, company: data.project.company,
    get_items_from: "Sales Order", for_warehouse: warehouses.source,
    sales_orders: [{ sales_order: selected.sales_order }],
    po_items: [{ item_code: selected.item_code, item_name: selected.item_name, description: selected.description,
      stock_uom: selected.stock_uom, planned_qty: Number(qty), planned_start_date: start.replace("T", " "),
      warehouse: warehouses.fg, sales_order: selected.sales_order, sales_order_item: selected.row }],
    mr_items: [], sub_assembly_items: [],
  } });
  return <FormSection title={t("manufacturing.plan")} description={t("manufacturing.directPlanningHelp")} icon={CalendarRange} action={<PlanCreationActions disabled={!canCreate} onOpen={review} />} actionClassName="w-full justify-center md:w-auto md:justify-end" headerClassName="border-b border-border pb-2" className="overflow-visible bg-transparent p-0 ring-0 hover:shadow-none [&>div:first-child>div:first-child]:flex [&>div:first-child>div:first-child]:items-start [&>div:first-child>div:first-child]:gap-2">
    <p className="mb-3 text-xs text-muted-foreground">{t("manufacturing.directPlanningCostReview")}</p>
    {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField label={t("manufacturing.productionItem")} required><SalesItemSearch rows={items} value={selected?.item_code || ""} selected={item} disabled={busy || loading} t={t} onSelect={(row) => { requestKey.current = null; setItem(row.row); setQty(row.pending_qty ?? ""); }} /></FormField>
      <FormField label={t("manufacturing.productionQuantity")} required><Input type="number" min="0" step="any" value={qty} disabled={busy} onChange={(e) => change(setQty)(e.target.value)} />{selected && <p className="text-xs text-muted-foreground">{t("manufacturing.pendingProductionQuantity", { qty: selected.pending_qty, uom: selected.stock_uom })}</p>}</FormField>
    </div>
    <div className="mt-4 grid gap-x-4 gap-y-3 border-t border-border/60 pt-4 sm:grid-cols-2 xl:grid-cols-3">
      <FormField label={t("manufacturing.start")} required><Input type="datetime-local" value={start} disabled={busy} onChange={(e) => change(setStart)(e.target.value)} /></FormField>
      <PlanningWarehouseFields company={data.project.company} warehouses={warehouses} disabled={busy} onChange={(key, value) => { requestKey.current = null; onWarehouse(key, value); }} />
    </div>
    {!loading && !items.length && <p className="mt-3 text-sm text-muted-foreground">{t("bomCreation.noSalesItems")}</p>}
    <div className="mt-4 flex justify-end border-t border-border/60 pt-3"><Button type="button" size="sm" disabled={!canCreate} onClick={() => submit()}>{t("common.save")}</Button></div>
  </FormSection>;
}
