import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { get } from "../../services/api";

export default function ScheduleSalesLineSelect({ order, value, disabled, onChange }) {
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
    <select id="sales_order_item" value={value || ""} disabled={disabled || !order || !ready || !!state.error} onChange={(event) => onChange(event.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-50">
      <option value="">{t(order ? "operationPlanning.selectSalesLine" : "operationPlanning.selectOrderFirst")}</option>
      {value && !selected && <option value={value}>{value}</option>}
      {ready && state.rows.map((row) => <option key={row.name} value={row.name}>{row.idx}. {row.item_code} · {row.item_name} · {row.qty} {row.uom || ""}</option>)}
    </select>
    {selected && <p className="text-xs text-muted-foreground">{selected.item_code} · {selected.qty} {selected.uom} {selected.delivery_date ? `· ${selected.delivery_date}` : ""}</p>}
    {ready && state.error && <p role="alert" className="text-xs text-destructive">{state.error}</p>}
  </div>;
}
