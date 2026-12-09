import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import FormSelect from "../../../components/FormSelect";
import SalesItemSearch from "./SalesItemSearch";
import { get } from "../../../services/api";
import { salesOrderStockQuantity } from "../../Production/projects/salesOrderQuantity";
import { plainText } from "../../../lib/displayText";

export default function ProjectSalesItemSelect({ project, value, disabled, onSelect, selectOrderLine = false, selectedRow = "", showOrderLines = false }) {
  const { t } = useTranslation();
  const [result, setResult] = useState({ project: "", rows: [], error: false });
  const [chosenLine, setChosenLine] = useState(null);
  useEffect(() => {
    let active = true;
    if (project) get("method/erpnext_ui.api.get_project_bom_sales_items", { project, include_bom_status: showOrderLines || selectOrderLine ? 1 : 0 })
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
  }, [project, selectOrderLine, showOrderLines]);
  const loading = Boolean(project) && result.project !== project;
  const rows = loading ? [] : result.rows;
  const availableRows = rows.filter((row) => !row.has_existing_bom);
  const byLine = selectOrderLine || showOrderLines;
  const options = byLine ? availableRows.map((row) => ({ value: row.row, label: [row.item_code, plainText(row.description) || row.item_name, row.sales_order, `${row.qty} ${row.uom || ""}`.trim()].filter(Boolean).join(" · ") })) : [...new Map(rows.map((row) => [row.item_code, { value: row.item_code, label: `${row.item_code} · ${row.item_name}` }])).values()];
  const matches = rows.filter((row) => row.item_code === value);
  const chosen = chosenLine?.project === project && chosenLine.item === value && rows.some((row) => row.row === chosenLine.row) ? chosenLine.row : "";
  const selected = selectOrderLine ? selectedRow : showOrderLines ? chosen || (matches.length === 1 ? matches[0].row : value ? `existing:${value}` : "") : value;
  const existingOutsideOrders = !selectOrderLine && !loading && value && !matches.length;
  if (!selectOrderLine && value && !options.some((option) => option.value === selected)) options.unshift({ value: selected, label: value });
  return <div className="space-y-1">
    {showOrderLines ? <SalesItemSearch rows={rows} availableRows={availableRows} value={value} selected={selected} disabled={disabled || !project || loading || result.error} t={t} onSelect={(row) => { setChosenLine({ project, item: row.item_code, row: row.row }); onSelect(row); }} /> : <FormSelect id="item" value={selected || ""} disabled={disabled || !project || loading || result.error} placeholder={t("bomCreation.selectProjectItem")} options={options}
      onChange={(code) => {
        if (showOrderLines && code?.startsWith("existing:")) return;
        const row = rows.find((entry) => (byLine ? entry.row : entry.item_code) === code);
        if (showOrderLines) setChosenLine(row ? { project, item: row.item_code, row: row.row } : null);
        onSelect(row);
      }} />}
    {!project && <p className="text-xs text-muted-foreground">{t("bomCreation.selectProjectFirst")}</p>}
    {!loading && result.error && <p role="alert" className="text-xs text-destructive">{t("bomCreation.projectItemsLoadFailed")}</p>}
    {existingOutsideOrders && project && !result.error && <p className="text-xs text-muted-foreground">{t("bomCreation.existingItemOutsideOrders")}</p>}
    {project && !loading && !result.error && !rows.length && <p className="text-xs text-muted-foreground">{t("bomCreation.noSalesItems")}</p>}
    {project && !loading && !result.error && rows.length > 0 && !availableRows.length && <p className="text-xs text-muted-foreground">{t("bomCreation.allProductsHaveBom")}</p>}
  </div>;
}
