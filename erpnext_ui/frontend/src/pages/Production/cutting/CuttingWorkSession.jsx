import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { get, post } from "../../../services/api";

export default function CuttingWorkSession({ plan, dirty }) {
  const { t } = useTranslation();
  const [result, setResult] = useState({ plan: "", session: null, error: "" });
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let active = true;
    get("method/addsol_nl_custom.addsol_nl_custom.plates.cutting_session.current", { plan_name: plan.name })
      .then((response) => { if (active) setResult({ plan: plan.name, session: response.message || null, error: "" }); })
      .catch((err) => { if (active) setResult({ plan: plan.name, session: null, error: err.message || t("production.cuttingSessionFailed") }); });
    return () => { active = false; };
  }, [plan.name, t, revision]);
  const run = async (action) => {
    setBusy(true); setError(""); setNotice("");
    try {
      await post(`method/addsol_nl_custom.addsol_nl_custom.plates.cutting_session.${action}`, { plan_name: plan.name });
      setNotice(t(action === "start" ? "production.cuttingSessionStarted" : action === "stop" ? "production.cuttingSessionStopped" : "production.cuttingSessionResolved"));
      setRevision((value) => value + 1);
    } catch (err) { setError(err.message || t("production.cuttingSessionFailed")); }
    finally { setBusy(false); }
  };
  const loaded = result.plan === plan.name;
  const session = loaded ? result.session : null;
  return <section className="my-3 space-y-2 rounded-md border border-border p-3 text-sm">
    <h2 className="font-semibold">{t("production.cuttingSession")}</h2>
    <p className="text-xs text-muted-foreground">{t("production.cuttingSessionHelp")}</p>
    {!loaded && <p>{t("common.loading")}</p>}
    {result.error && <p role="alert" className="text-destructive">{result.error}</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {session && <p className="text-xs text-muted-foreground">{t("production.cuttingSessionActive", { user: session.started_by, date: session.started_at })}</p>}
    <Button type="button" size="sm" disabled={!loaded || !!result.error || dirty || busy || (!session && (!plan.source_serial_no || !plan.cutting_warehouse || !(plan.job_cards || []).length))} onClick={() => run(session ? "stop" : "start")}>{t(session ? "production.stopCuttingSession" : "production.startCuttingSession")}</Button>
    {session && <Button type="button" variant="outline" size="sm" className="ms-2" disabled={dirty || busy} onClick={() => run("resolve")}>{t("production.resolveCuttingSession")}</Button>}
  </section>;
}
