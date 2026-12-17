import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { get } from "../../services/api";
import { FormField } from "../../components/FormField";
import { Input } from "../../components/ui/input";

export default function ScheduleSalesLineSelect({ order, value, disabled, required, error, onChange }) {
  const { t } = useTranslation();
  const [state, setState] = useState({ order: "", rows: [], error: "" });
  useEffect(() => {
    if (!order) return;
    let active = true;
    get(`resource/Sales%20Order/${encodeURIComponent(order)}`)
      .then((response) => { if (active) setState({ order, rows: response.data?.items || [], error: "" }); })
      .catch((error) => { if (active) setState({ order, rows: [], error: error.message }); });
    return () => { active = false; };
  }, [order]);
  const ready = state.order === order;
  const selected = ready && state.rows.find((row) => row.name === value);
  return <div className="space-y-1">
    <div className="grid items-start gap-3 sm:grid-cols-4">
      <FormField className="min-w-0 sm:col-span-2" label={t("operationPlanning.productionItem")} name="sales_order_item" htmlFor="sales_order_item" required={required} error={error}>
        <select id="sales_order_item" value={value || ""} disabled={disabled || !order || !ready || !!state.error} onChange={(event) => onChange(event.target.value)} className="h-8 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm disabled:opacity-50 md:h-7">
          <option value="">{t(order ? "operationPlanning.selectSalesLine" : "operationPlanning.selectOrderFirst")}</option>
          {value && !selected && <option value={value}>{value}</option>}
          {ready && state.rows.map((row) => <option key={row.name} value={row.name}>{row.idx}. {row.item_code} · {row.item_name} · {row.qty} {row.uom || ""}</option>)}
        </select>
      </FormField>
      <FormField label={t("operationPlanning.salesOrderQuantity")} htmlFor="schedule-sales-quantity">
        <Input id="schedule-sales-quantity" value={selected?.qty ?? ""} readOnly aria-readonly="true" className="bg-muted/50" />
      </FormField>
      <FormField label={t("operationPlanning.salesOrderUom")} htmlFor="schedule-sales-uom">
        <Input id="schedule-sales-uom" value={selected?.uom || ""} readOnly aria-readonly="true" className="bg-muted/50" />
      </FormField>
    </div>
    {ready && state.error && <p role="alert" className="text-xs text-destructive">{state.error}</p>}
  </div>;
}
