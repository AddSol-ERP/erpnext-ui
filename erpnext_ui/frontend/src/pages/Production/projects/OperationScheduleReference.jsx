import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { get } from "../../../services/api";
import { Button } from "../../../components/ui/button";
import { useOperationDays } from "./useOperationDays";
import PlannedResources from "./PlannedResources.jsx";

export default function OperationScheduleReference({ savedBom, project, salesOrder, salesOrderItem, selectedPlan, operationSource, operations, approvalRules = [], onApplyPlannedRule }) {
  const { t } = useTranslation();
  const key = JSON.stringify([salesOrder, salesOrderItem, savedBom]);
  const [state, setState] = useState({ key: "", plans: [], error: "" });
  const saved = state.key === key ? state.saved || [] : [];
  const duration = useOperationDays(saved);
  const missingHeads = JSON.stringify([...new Set((operations || []).filter((op) => !op.custom_operation_head && op.operation).map((op) => op.operation))].sort());
  const [heads, setHeads] = useState({ key: "[]", values: {}, error: "" });
  useEffect(() => {
    const names = JSON.parse(missingHeads);
    if (!names.length) return;
    let active = true;
    get("resource/Operation", { fields: JSON.stringify(["name", "custom_operation_head"]), filters: JSON.stringify([["name", "in", names]]), limit_page_length: names.length })
      .then((response) => { if (active) setHeads({ key: missingHeads, values: Object.fromEntries((response.data || []).map((row) => [row.name, row.custom_operation_head])), error: "" }); })
      .catch((error) => { if (active) setHeads({ key: missingHeads, values: {}, error: error.message }); });
    return () => { active = false; };
  }, [missingHeads]);
  useEffect(() => {
    if (!salesOrder || !salesOrderItem) return;
    let active = true;
    // A saved direct plan owns a submitted BOM. Reopening it must show the
    // confirmed workstation and time even if the Operation defaults changed.
    Promise.all([
      get("method/erpnext_ui.operation_planning.get_sales_line_schedules", { sales_order: salesOrder, sales_order_item: salesOrderItem }),
      savedBom ? get(`resource/BOM/${encodeURIComponent(savedBom)}`).catch(() => null) : null,
    ]).then(([response, bom]) => {
      if (active) setState({ key, plans: response.message || [], error: "",
        saved: (bom?.data?.operations || []).filter(row => Number(row.fixed_time)) });
    })
      .catch((error) => { if (active) setState({ key, plans: [], error: error.message }); });
    return () => { active = false; };
  }, [key, salesOrder, salesOrderItem, savedBom]);
  if (!salesOrder || !salesOrderItem) return null;
  const headsReady = missingHeads === "[]" || heads.key === missingHeads;
  const plans = selectedPlan ? state.plans.filter((plan) => plan.name === selectedPlan) : state.plans;
  const headOf = (op) => op.custom_operation_head || (headsReady ? heads.values[op.operation] : "");
  return <section className="mt-5 space-y-2 border-t border-border/60 pt-4">
    <h3 className="text-sm font-semibold">{t("operationPlanning.title")}</h3>
    {selectedPlan && operationSource && <p className="text-xs text-muted-foreground">{t("manufacturing.operationSource", { defaultValue: "Operations to use" })}: {operationSource === "Operation Plan" ? t("manufacturing.useOperationPlan", { defaultValue: "Operation Plan" }) : t("manufacturing.useBomOperations", { defaultValue: "BOM operations" })}</p>}
    {saved.map(row => {
      const estimate = duration(row);
      return <p key={row.name} className="break-words text-sm">
        {row.operation} · {row.workstation} · {t(estimate ? "manufacturing.estimatedDays" : "manufacturing.durationMinutes")} {estimate?.days ?? row.time_in_mins}
      </p>;
    })}
    {!headsReady && <p className="text-xs text-muted-foreground">{t("common.loading")}</p>}
    {headsReady && heads.error && missingHeads !== "[]" && <p role="alert" className="text-xs text-destructive">{heads.error}</p>}
    {state.key !== key ? <p className="text-sm text-muted-foreground">{t("common.loading")}</p> : state.error ? <p role="alert" className="text-sm text-destructive">{state.error}</p> : !plans.length ? <p className="text-sm text-muted-foreground">{selectedPlan ? t("manufacturing.operationPlanUnavailable", { defaultValue: "This operation plan is unavailable, has no pending quantity, or you do not have access to it. Select another plan." }) : t("operationPlanning.noLinePlan")}</p> : <>
      {plans.length > 1 && <p role="alert" className="text-sm text-amber-700">{t("operationPlanning.multipleLinePlans")}</p>}
      {plans.map((plan) => <div key={plan.name} className="space-y-2">
        <Link className="text-sm text-primary underline" to={`/projects/view/${encodeURIComponent(project)}/operation-planning/Operation%20Schedule%20Plan/${encodeURIComponent(plan.name)}`}>{plan.name}</Link>
        <div className="divide-y divide-border">{plan.items.map((row, index) => {
          const matches = (operations || []).filter((op) => headOf(op) === row.operation_head);
          const conflict = matches.some((op) => {
            const actual = approvalRules.filter((rule) => rule.operation_row === op.name);
            const planned = [row.before_start_template, row.after_work_template, row.approval_template].filter(Boolean).sort();
            return !!op.custom_approval_stage || JSON.stringify(actual.map((rule) => rule.approval_template || "").sort()) !== JSON.stringify(planned);
          });
          return <div key={`${row.operation_head}-${index}`} className="space-y-1 py-2 text-sm"><div className="flex flex-wrap justify-between gap-x-3 gap-y-1"><span><strong>{t("operationPlanning.tentative")}:</strong> {row.operation_head}{[row.before_start_template, row.after_work_template, row.approval_template].filter(Boolean).map((rule) => ` · ${rule}`)}</span><span className="text-muted-foreground">{row.start_date} – {row.end_date}</span></div>
            {operations && headsReady && <p className="text-xs text-muted-foreground">{matches.length ? matches.map((op) => {
              const rules = approvalRules.filter((rule) => rule.operation_row === op.name).map((rule) => rule.approval_template || rule.instruction_snapshot || rule.instruction).filter(Boolean);
              return `${t("operationPlanning.production")}: ${op.operation}${rules.length ? ` (${rules.join(", ")})` : ""} · ${op.planned_start_time || "—"} – ${op.planned_end_time || "—"}${op.workstation ? ` · ${op.workstation}` : ""}`;
            }).join(" · ") : t("operationPlanning.noMatchingOperation")}</p>}
            {conflict && <p role="alert" className="text-xs text-destructive">{t("operationPlanning.ruleConflict")}</p>}
            {matches.length > 1 && <p role="alert" className="text-xs text-destructive">{t("operationPlanning.ambiguousOperations")}</p>}
            {conflict && plans.length === 1 && matches.length === 1 && matches[0].name && onApplyPlannedRule && <Button type="button" size="sm" variant="outline" onClick={() => onApplyPlannedRule(matches[0].name, row, matches[0].operation)}>{t("operationPlanning.usePlannedRule")}</Button>}
          </div>;
        })}</div>
        {operations && headsReady && operations.filter((op) => !plan.items.some((row) => row.operation_head === headOf(op))).map((op, index) => <p key={op.name || index} className="text-xs text-muted-foreground">{t("operationPlanning.unplannedOperation", { operation: op.operation })}</p>)}
        {!!plan.resources?.length && <div><h4 className="mb-1 text-xs font-semibold">{t("operationPlanning.resources", { defaultValue: "Planned resources" })}</h4><PlannedResources resources={plan.resources} /></div>}
      </div>)}
    </>}
  </section>;
}
