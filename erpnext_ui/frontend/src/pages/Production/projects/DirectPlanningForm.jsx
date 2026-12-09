import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CalendarRange } from "lucide-react";
import { get, post } from "../../../services/api";
import { plainText } from "../../../lib/displayText";
import FormSection from "../../../components/FormSection";
import { FormField } from "../../../components/FormField";
import FormSelect from "../../../components/FormSelect";
import LinkField from "../../../components/LinkField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function DirectPlanningForm({ project, data, onCreated }) {
  const { t } = useTranslation();
  const [items, setItems] = useState([]);
  const [item, setItem] = useState("");
  const [qty, setQty] = useState("");
  const [start, setStart] = useState("");
  const [source, setSource] = useState(data.warehouse_defaults?.source || "");
  const [fg, setFg] = useState(data.warehouse_defaults?.fg || "");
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
  const submit = async () => {
    if (busy || !selected) return;
    setBusy(true); setError("");
    if (!requestKey.current) requestKey.current = crypto.randomUUID();
    try {
      const response = await post("method/erpnext_ui.direct_planning.create_direct_plan", {
        project, sales_order: selected.sales_order, sales_order_item: selected.row, quantity: qty,
        source_warehouse: source, fg_warehouse: fg, planned_start: start.replace("T", " "), request_key: requestKey.current,
      });
      if (!response.message?.name) throw new Error(t("manufacturing.planSaveMissingName"));
      await onCreated(response.message.name);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const validQty = Number.isFinite(Number(qty)) && Number(qty) > 0 && Number(qty) <= Number(selected?.pending_qty || 0);
  const filters = { company: data.project.company, is_group: 0, disabled: 0 };
  return <FormSection title={t("manufacturing.plan")} description={t("manufacturing.directPlanningHelp")} icon={CalendarRange} className="overflow-visible bg-transparent p-0 ring-0 hover:shadow-none [&>div:first-child>div:first-child]:flex [&>div:first-child>div:first-child]:items-start [&>div:first-child>div:first-child]:gap-2">
    <p className="mb-3 text-xs text-muted-foreground">{t("manufacturing.directPlanningCostReview")}</p>
    {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField label={t("manufacturing.productionItem")} required><FormSelect value={item} disabled={busy || loading} placeholder={t("manufacturing.select")} options={items.map((row) => ({ value: row.row, label: `${row.item_code} · ${plainText(row.description) || row.item_name} · ${row.sales_order}` }))} onChange={change(setItem)} /></FormField>
      <FormField label={t("manufacturing.productionQuantity")} required><Input type="number" min="0" step="any" value={qty} disabled={busy} onChange={(e) => change(setQty)(e.target.value)} />{selected && <p className="text-xs text-muted-foreground">{t("manufacturing.pendingProductionQuantity", { qty: selected.pending_qty, uom: selected.stock_uom })}</p>}</FormField>
    </div>
    <div className="mt-4 grid gap-x-4 gap-y-3 border-t border-border/60 pt-4 sm:grid-cols-2 xl:grid-cols-3">
      <FormField label={t("manufacturing.start")} required><Input type="datetime-local" value={start} disabled={busy} onChange={(e) => change(setStart)(e.target.value)} /></FormField>
      <FormField label={t("manufacturing.sourceWarehouse")} required><LinkField doctype="Warehouse" filters={filters} value={source} disabled={busy} onChange={change(setSource)} /></FormField>
      <FormField label={t("manufacturing.fgWarehouse")} required><LinkField doctype="Warehouse" filters={filters} value={fg} disabled={busy} onChange={change(setFg)} /></FormField>
    </div>
    {!loading && !items.length && <p className="mt-3 text-sm text-muted-foreground">{t("bomCreation.noSalesItems")}</p>}
    <div className="mt-4 flex justify-end border-t border-border/60 pt-3"><Button type="button" size="sm" disabled={busy || !selected || !validQty || !start || !source || !fg} onClick={submit}>{t("common.save")}</Button></div>
  </FormSection>;
}
