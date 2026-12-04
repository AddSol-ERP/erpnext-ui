import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { get, post } from "../../../services/api";

export default function CuttingSourceRequest({ plan, dirty }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [result, setResult] = useState({ plan: "", rows: [], receipt: null, error: "" });
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!plan?.name) return;
    let active = true;
    get("resource/Material Request", { fields: JSON.stringify(["name", "status", "docstatus", "per_ordered"]), filters: JSON.stringify([["custom_cutting_plan", "=", plan.name], ["docstatus", "!=", 2]]), order_by: "modified desc", limit_page_length: 1 })
      .then(async (response) => {
        const rows = response.data || [];
        const receipt = rows.length ? await get("method/addsol_nl_custom.addsol_nl_custom.plates.cutting_request.get_source_receipt", { plan_name: plan.name, request_name: rows[0].name }) : null;
        if (active) setResult({ plan: plan.name, rows, receipt: receipt?.message || null, error: "" });
      })
      .catch((err) => { if (active) setResult({ plan: plan.name, rows: [], receipt: null, error: err.message || t("production.cuttingRequestLoadFailed") }); });
    return () => { active = false; };
  }, [plan?.name, t, revision]);
  const request = async () => {
    setBusy(true); setError("");
    try {
      await post("method/addsol_nl_custom.addsol_nl_custom.plates.cutting_request.request_source", { plan_name: plan.name });
      setRevision((value) => value + 1);
    } catch (err) { setError(err.message || t("production.cuttingRequestFailed")); }
    finally { setBusy(false); }
  };
  const loaded = result.plan === plan.name;
  const current = loaded ? result.rows[0] : null;
  const acknowledge = async () => {
    setBusy(true); setError("");
    try {
      await post("method/addsol_nl_custom.addsol_nl_custom.plates.cutting_request.acknowledge_source", { plan_name: plan.name, request_name: current.name });
      setRevision((value) => value + 1);
    } catch (err) { setError(err.message || t("production.cuttingReceiptFailed")); }
    finally { setBusy(false); }
  };
  return <section className="my-3 space-y-2 rounded-md border border-border p-3 text-sm">
    <h2 className="font-semibold">{t("production.cuttingSourceRequest")}</h2>
    <p className="text-xs text-muted-foreground">{t("production.cuttingSourceRequestHelp")}</p>
    {dirty && <p className="text-xs text-muted-foreground">{t("production.cuttingSaveFirst")}</p>}
    {!loaded && <p>{t("common.loading")}</p>}
    {loaded && result.error && <p role="alert" className="text-destructive">{t("production.cuttingRequestLoadFailed")}: {result.error}</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {current ? <Button type="button" variant="outline" size="sm" onClick={() => navigate(`/store/material-request/${encodeURIComponent(current.name)}`)}>{current.name} · {current.status || "—"} · {Number(current.per_ordered || 0).toLocaleString()}%</Button> : <Button type="button" size="sm" onClick={request} disabled={!loaded || !!result.error || dirty || busy || !plan.source_serial_no || !plan.cutting_warehouse}>{t("production.cuttingRequestAction")}</Button>}
    {current && result.receipt && <p role="status" className="text-xs text-muted-foreground">{t("production.cuttingReceived", { user: result.receipt.received_by, date: result.receipt.received_at })}</p>}
    {current && !result.receipt && <Button type="button" size="sm" className="ms-2" onClick={acknowledge} disabled={dirty || busy || Number(current.docstatus) !== 1 || Number(current.per_ordered || 0) < 100}>{t("production.cuttingAcknowledge")}</Button>}
  </section>;
}
