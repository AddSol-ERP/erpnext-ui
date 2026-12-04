import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { get, post } from "../../../../services/api";
import LinkField from "../../../../components/LinkField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { localDateISO } from "../../../../utils/localDateTime";

export default function JobCardMaterials({ workOrder, jobCard }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [result, setResult] = useState({ order: "", data: null, error: "" });
  const [requests, setRequests] = useState({ card: "", data: [], error: "" });
  const [revision, setRevision] = useState(0);
  const [item, setItem] = useState("");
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

  useEffect(() => {
    if (!jobCard) return;
    let active = true;
    get("resource/Material Request", {
      fields: JSON.stringify(["name", "status", "docstatus", "transaction_date", "per_ordered"]),
      or_filters: JSON.stringify([["job_card", "=", jobCard], ["custom_store_job_card", "=", jobCard]]),
      order_by: "modified desc", limit_page_length: 0,
    }).then((response) => { if (active) setRequests({ card: jobCard, data: response.data || [], error: "" }); })
      .catch((error) => { if (active) setRequests({ card: jobCard, data: [], error: error.message || t("production.materialRequestsLoadFailed") }); });
    return () => { active = false; };
  }, [jobCard, t, revision]);

  const requestMaterial = async (event) => {
    event.preventDefault();
    setBusy(true); setNotice(""); setSubmitError("");
    try {
      const response = await post("method/erpnext_ui.api.create_job_card_material_request", { job_card: jobCard, item_code: item, qty: quantity, source_warehouse: source, schedule_date: date });
      setNotice(t("production.materialRequestCreated", { name: response.message.name }));
      setItem(""); setQuantity(""); setRevision((value) => value + 1);
    } catch (error) { setSubmitError(error.message || t("production.materialRequestFailed")); }
    finally { setBusy(false); }
  };

  if (!workOrder) return <p className="text-sm text-muted-foreground">{t("production.noMaterialWorkOrder")}</p>;
  if (result.order !== workOrder) return <p className="text-sm">{t("common.loading")}</p>;
  if (result.error) return <p role="alert" className="text-sm text-destructive">{t("production.materialsLoadFailed")}: {result.error}</p>;
  const rows = result.data?.required_items || [];
  return <section className="space-y-3">
    <form className="space-y-2 rounded-md border p-3" onSubmit={requestMaterial}>
      <h3 className="text-sm font-semibold">{t("production.requestMaterial")}</h3>
      <p className="text-xs text-muted-foreground">{t("production.requestMaterialHelp")}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm">{t("production.materialItem")}<LinkField doctype="Item" value={item} onChange={setItem} disabled={busy} /></label>
        <label className="text-sm">{t("production.requestQuantity")}<Input type="number" min="0.000001" step="any" value={quantity} onChange={(event) => setQuantity(event.target.value)} disabled={busy} required /></label>
        <label className="text-sm">{t("production.requestSource")}<LinkField doctype="Warehouse" value={source} onChange={setSource} disabled={busy} /></label>
        <label className="text-sm">{t("production.requestDate")}<Input type="date" value={date} onChange={(event) => setDate(event.target.value)} disabled={busy} required /></label>
      </div>
      {notice && <p role="status" className="text-sm">{notice}</p>}{submitError && <p role="alert" className="text-sm text-destructive">{submitError}</p>}
      <Button type="submit" size="sm" disabled={busy || !item || !source || !date || !(Number(quantity) > 0)}>{t("production.requestMaterial")}</Button>
    </form>
    <p className="text-sm text-muted-foreground">{t("production.workOrderMaterialsHelp")}</p>
    {!rows.length ? <p className="text-sm text-muted-foreground">{t("production.noWorkOrderMaterials")}</p> : <div className="overflow-x-auto rounded-md border"><table className="w-full text-start text-sm"><thead className="bg-muted/40"><tr>
      <th className="p-2 text-start">{t("production.materialItem")}</th><th className="p-2 text-start">{t("production.operation")}</th><th className="p-2 text-end">{t("production.materialRequired")}</th><th className="p-2 text-end">{t("production.materialTransferred")}</th><th className="p-2 text-end">{t("production.materialOutstanding")}</th>
    </tr></thead><tbody>{rows.map((row, index) => <tr className="border-t" key={row.name || index}>
      <td className="p-2"><span className="font-medium">{row.item_code}</span>{row.item_name && row.item_name !== row.item_code && <span className="block text-xs text-muted-foreground">{row.item_name}</span>}</td><td className="p-2">{row.operation || "—"}</td><td className="p-2 text-end">{row.required_qty || 0} {row.stock_uom || ""}</td><td className="p-2 text-end">{row.transferred_qty || 0}</td><td className="p-2 text-end">{Math.max(0, (Number(row.required_qty) || 0) - (Number(row.transferred_qty) || 0)).toLocaleString(undefined, { maximumFractionDigits: 6 })}</td>
    </tr>)}</tbody></table></div>}
    <div className="space-y-2 border-t pt-3">
      <h3 className="text-sm font-semibold">{t("production.materialRequestsTitle")}</h3>
      {requests.card !== jobCard ? <p className="text-sm">{t("common.loading")}</p> : requests.error ? <p role="alert" className="text-sm text-destructive">{t("production.materialRequestsLoadFailed")}: {requests.error}</p> : !requests.data.length ? <p className="text-sm text-muted-foreground">{t("production.noJobMaterialRequests")}</p> : <div className="divide-y rounded-md border">{requests.data.map((request) => <button key={request.name} type="button" className="flex w-full flex-wrap justify-between gap-2 p-2 text-start text-sm hover:bg-muted/50" onClick={() => navigate(`/store/material-request/${encodeURIComponent(request.name)}`)}>
        <span className="font-medium">{request.name}</span><span className="text-muted-foreground">{request.transaction_date} · {request.status || "—"} · {Number(request.per_ordered || 0).toLocaleString()}%</span>
      </button>)}</div>}
    </div>
  </section>;
}
