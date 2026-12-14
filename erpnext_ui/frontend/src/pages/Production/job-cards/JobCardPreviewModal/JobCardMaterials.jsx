import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { get, post } from "../../../../services/api";
import LinkField from "../../../../components/LinkField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { localDateISO } from "../../../../utils/localDateTime";

export default function JobCardMaterials({ workOrder, jobCard, requests, onRequestsChanged, onViewRequests }) {
  const { t } = useTranslation();
  const [result, setResult] = useState({ order: "", data: null, error: "" });
  const [item, setItem] = useState(null);
  const [filter, setFilter] = useState("");
  const [quantity, setQuantity] = useState("");
  const [source, setSource] = useState("");
  const [date, setDate] = useState(localDateISO);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [submitError, setSubmitError] = useState("");
  useEffect(() => {
    if (!workOrder) return;
    let active = true;
    get(`resource/Work Order/${encodeURIComponent(workOrder)}`)
      .then((response) => { if (active) setResult({ order: workOrder, data: response.data, error: "" }); })
      .catch((error) => { if (active) setResult({ order: workOrder, data: null, error: error.message || t("production.materialsLoadFailed") }); });
    return () => { active = false; };
  }, [workOrder, t]);

  const requestMaterial = async (event) => {
    event.preventDefault();
    setBusy(true); setNotice(""); setSubmitError("");
    try {
      const response = await post("method/erpnext_ui.api.create_job_card_material_request", { job_card: jobCard, item_code: item, qty: quantity, source_warehouse: source, schedule_date: date });
      setNotice(t("production.materialRequestCreated", { name: response.message.name }));
      setItem(null); setQuantity(""); onRequestsChanged();
    } catch (error) { setSubmitError(error.message || t("production.materialRequestFailed")); }
    finally { setBusy(false); }
  };

  if (!workOrder) return <p className="text-sm text-muted-foreground">{t("production.noMaterialWorkOrder")}</p>;
  if (result.order !== workOrder) return <p className="text-sm">{t("common.loading")}</p>;
  if (result.error) return <p role="alert" className="text-sm text-destructive">{t("production.materialsLoadFailed")}: {result.error}</p>;
  const rows = (result.data?.required_items || []).filter((row) => `${row.item_code || ""} ${row.item_name || ""} ${row.operation || ""}`.toLowerCase().includes(filter.toLowerCase()));
  const openRequest = (row) => { setItem(row.item_code); setQuantity(""); setSubmitError(""); };
  const requestStatus = (row) => {
    if (requests.card !== jobCard) return t("common.loading");
    if (requests.error) return t("production.materialRequestsLoadFailed");
    const count = requests.data.filter((request) => request.items.some((entry) => entry.item_code === row.item_code)).length;
    return count ? <Button type="button" size="sm" variant="link" className="h-auto p-0 text-start whitespace-normal" onClick={() => onViewRequests(row.item_code)}>{t("production.viewItemRequests", { count })}</Button> : t("production.noRequestsForItem");
  };
  const outstanding = (row) => Math.max(0, (Number(row.required_qty) || 0) - (Number(row.transferred_qty) || 0)).toLocaleString(undefined, { maximumFractionDigits: 6 });
  return <section className="space-y-3">
    <div className="flex flex-wrap justify-between gap-2"><p className="text-sm text-muted-foreground">{t("production.workOrderMaterialsHelp")}</p><Button type="button" size="sm" variant="outline" onClick={() => { setItem(""); setSubmitError(""); }}>{t("production.requestOtherMaterial")}</Button></div>
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {item !== null && <form className="space-y-3 border-y border-border/50 py-3" onSubmit={requestMaterial}>
      <div className="flex justify-between"><h3 className="text-sm font-semibold">{t("production.requestMaterial")}</h3><Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setItem(null)}>{t("common.cancel")}</Button></div>
      <p className="text-xs text-muted-foreground">{t("production.requestMaterialHelp")}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm">{t("production.materialItem")}<LinkField doctype="Item" value={item} onChange={setItem} disabled={busy} /></label>
        <label className="text-sm">{t("production.requestQuantity")}<Input type="number" min="0.000001" step="any" value={quantity} onChange={(event) => setQuantity(event.target.value)} disabled={busy} required /></label>
        <label className="text-sm">{t("production.requestSource")}<LinkField doctype="Warehouse" value={source} onChange={setSource} disabled={busy} /></label>
        <label className="text-sm">{t("production.requestDate")}<Input type="date" value={date} onChange={(event) => setDate(event.target.value)} disabled={busy} required /></label>
      </div>
      {notice && <p role="status" className="text-sm">{notice}</p>}{submitError && <p role="alert" className="text-sm text-destructive">{submitError}</p>}
      <Button type="submit" size="sm" disabled={busy || !item || !source || !date || !(Number(quantity) > 0)}>{t("production.requestMaterial")}</Button>
    </form>}
    <Input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("production.filterMaterials")} aria-label={t("production.filterMaterials")} />
    {requests.error && <p role="alert" className="text-sm text-destructive">{requests.error}</p>}
    {!rows.length ? <p className="text-sm text-muted-foreground">{filter ? t("production.noMatchingMaterials") : t("production.noWorkOrderMaterials")}</p> : <>
      <div className="divide-y divide-border xl:hidden">
        {rows.map((row, index) => <article key={row.name || index} className="space-y-3 py-3 text-sm">
          <div className="min-w-0"><p className="break-words [overflow-wrap:anywhere] font-medium">{row.item_code}</p>{row.item_name && row.item_name !== row.item_code && <p className="break-words [overflow-wrap:anywhere] text-xs text-muted-foreground">{row.item_name}</p>}</div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
            <div className="min-w-0"><dt className="text-xs text-muted-foreground">{t("production.operation")}</dt><dd className="break-words [overflow-wrap:anywhere]">{row.operation || "—"}</dd></div>
            <div className="min-w-0"><dt className="text-xs text-muted-foreground">{t("production.materialRequired")}</dt><dd>{row.required_qty || 0} {row.stock_uom || ""}</dd></div>
            <div className="min-w-0"><dt className="text-xs text-muted-foreground">{t("production.materialTransferred")}</dt><dd>{row.transferred_qty || 0} {row.stock_uom || ""}</dd></div>
            <div className="min-w-0"><dt className="text-xs text-muted-foreground">{t("production.materialOutstanding")}</dt><dd>{outstanding(row)} {row.stock_uom || ""}</dd></div>
          </dl>
          <div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0 text-xs">{requestStatus(row)}</div><Button type="button" size="sm" variant="outline" onClick={() => openRequest(row)}>{t("production.requestMaterial")}</Button></div>
        </article>)}
      </div>
      <div className="hidden xl:block"><table className="w-full table-fixed text-start text-sm"><thead className="bg-muted/40"><tr>
        <th className="w-1/5 p-2 text-start">{t("production.materialItem")}</th><th className="p-2 text-start">{t("production.operation")}</th><th className="p-2 text-end">{t("production.materialRequired")}</th><th className="p-2 text-end">{t("production.materialTransferred")}</th><th className="p-2 text-end">{t("production.materialOutstanding")}</th><th className="p-2 text-start">{t("production.materialRequestsTab")}</th><th className="p-2"><span className="sr-only">{t("production.requestMaterial")}</span></th>
      </tr></thead><tbody>{rows.map((row, index) => <tr className="border-t" key={row.name || index}>
        <td className="break-words [overflow-wrap:anywhere] p-2"><span className="font-medium">{row.item_code}</span>{row.item_name && row.item_name !== row.item_code && <span className="block text-xs text-muted-foreground">{row.item_name}</span>}</td><td className="break-words [overflow-wrap:anywhere] p-2">{row.operation || "—"}</td><td className="p-2 text-end">{row.required_qty || 0} {row.stock_uom || ""}</td><td className="p-2 text-end">{row.transferred_qty || 0}</td><td className="p-2 text-end">{outstanding(row)}</td><td className="p-2 text-xs">{requestStatus(row)}</td><td className="p-2"><Button type="button" size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal" onClick={() => openRequest(row)}>{t("production.requestMaterial")}</Button></td>
      </tr>)}</tbody></table></div>
    </>}
  </section>;
}
