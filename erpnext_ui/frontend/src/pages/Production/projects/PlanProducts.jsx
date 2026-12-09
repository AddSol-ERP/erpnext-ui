import { useEffect, useState } from "react";
import { get } from "../../../services/api";
import { plainText } from "../../../lib/displayText";

export default function PlanProducts({ rows = [], error, t }) {
  const [result, setResult] = useState({ key: "", items: {} });
  const key = JSON.stringify([...new Set(rows.map((row) => row.item_code).filter(Boolean))].sort());
  useEffect(() => {
    const codes = JSON.parse(key);
    if (!codes.length) return undefined;
    let active = true;
    Promise.all(codes.map(async (code) => {
      try {
        const response = await get(`resource/Item/${encodeURIComponent(code)}`);
        return [code, { name: response.data?.item_name || "", description: plainText(response.data?.description || "") }];
      } catch { return [code, { unavailable: true }]; }
    })).then((entries) => { if (active) setResult({ key, items: Object.fromEntries(entries) }); });
    return () => { active = false; };
  }, [key]);
  const items = result.key === key ? result.items : {};
  return <div>
    {error && <p role="alert" className="mb-2 text-sm text-destructive">{error}</p>}
    {!rows.length ? <p className="py-3 text-sm text-muted-foreground">{t("productionPlanForm.noProducts")}</p> : <div className="divide-y divide-border">{rows.map((row, index) => {
      const item = items[row.item_code];
      const name = row.item_name || item?.name || row.item_code || "—";
      const description = plainText(row.description) || item?.description || "";
      const dates = [[t("productionPlanForm.plannedStart"), row.planned_start_date], [t("productionPlanForm.plannedEnd"), row.planned_end_date], [t("productionPlanForm.deliveryDate"), row.delivery_date || row.expected_delivery_date]].filter(([, value], dateIndex) => dateIndex === 0 || value);
      return <div key={row.name || index} className="grid min-w-0 gap-2 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,auto)]">
        <div className="min-w-0"><p className="break-words font-medium">{row.item_code || "—"}</p>{name !== row.item_code && <p className="break-words text-sm">{name}</p>}{description && description !== name && description !== row.item_code && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">{description}</p>}{item?.unavailable && !row.item_name && !row.description && <p className="mt-1 text-xs text-muted-foreground">{t("productionPlanForm.itemDetailsUnavailable")}</p>}</div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm"><div><dt className="text-xs text-muted-foreground">{t("productionPlanForm.plannedQuantity")}</dt><dd className="tabular-nums">{row.planned_qty ?? "—"} {row.stock_uom || row.uom || ""}</dd></div>{dates.map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words tabular-nums">{value || "—"}</dd></div>)}</dl>
      </div>;
    })}</div>}
  </div>;
}
