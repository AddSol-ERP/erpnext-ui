import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import FormSelect from "../../../components/FormSelect";
import { get } from "../../../services/api";
import { salesOrderStockQuantity } from "../../Production/projects/salesOrderQuantity";
import { plainText } from "../../../lib/displayText";

export default function ProjectSalesItemSelect({ project, value, disabled, onSelect, selectOrderLine = false, selectedRow = "" }) {
  const { t } = useTranslation();
  const [result, setResult] = useState({ project: "", rows: [], error: false });
  useEffect(() => {
    let active = true;
    if (project) get("method/erpnext_ui.api.get_project_bom_sales_items", { project })
      .then(async (response) => {
        const rows = response.message || [];
        if (!selectOrderLine) return rows;
        const missingOrders = [...new Set(rows.filter((row) => salesOrderStockQuantity(row) === null).map((row) => row.sales_order).filter(Boolean))];
        const orders = await Promise.all(missingOrders.map(async (name) => {
          try { return [name, (await get(`resource/Sales%20Order/${encodeURIComponent(name)}`)).data]; }
          catch { return [name, null]; }
        }));
        const byName = Object.fromEntries(orders);
        return rows.map((row) => {
          const source = byName[row.sales_order]?.items?.find((item) => item.name === row.row);
          return salesOrderStockQuantity(row) === null && source ? { ...row, stock_qty: source.stock_qty, conversion_factor: source.conversion_factor } : row;
        });
      })
      .then((rows) => { if (active) setResult({ project, rows, error: false }); })
      .catch(() => { if (active) setResult({ project, rows: [], error: true }); });
    return () => { active = false; };
  }, [project, selectOrderLine]);
  const loading = result.project !== project;
  const rows = loading ? [] : result.rows;
  const options = selectOrderLine ? rows.map((row) => ({ value: row.row, label: [row.item_code, plainText(row.description) || row.item_name, row.sales_order, `${row.qty} ${row.uom || ""}`.trim()].filter(Boolean).join(" · ") })) : [...new Map(rows.map((row) => [row.item_code, { value: row.item_code, label: `${row.item_code} · ${row.item_name}` }])).values()];
  const selected = selectOrderLine ? selectedRow : value;
  const existingOutsideOrders = !selectOrderLine && !loading && value && !options.some((option) => option.value === value);
  if (!selectOrderLine && value && !options.some((option) => option.value === value)) options.unshift({ value, label: value });
  return <div className="space-y-1">
    <FormSelect id="item" value={selected || ""} disabled={disabled || loading || result.error} placeholder={t("bomCreation.selectProjectItem")} options={options}
      onChange={(code) => onSelect(rows.find((row) => (selectOrderLine ? row.row : row.item_code) === code))} />
    {!loading && result.error && <p role="alert" className="text-xs text-destructive">{t("bomCreation.projectItemsLoadFailed")}</p>}
    {existingOutsideOrders && !result.error && <p className="text-xs text-muted-foreground">{t("bomCreation.existingItemOutsideOrders")}</p>}
    {!loading && !result.error && !rows.length && <p className="text-xs text-muted-foreground">{t("bomCreation.noSalesItems")}</p>}
  </div>;
}
