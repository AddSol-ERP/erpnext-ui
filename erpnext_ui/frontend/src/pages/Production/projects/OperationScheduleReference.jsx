import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { get } from "../../../services/api";

export default function OperationScheduleReference({ project, salesOrder, salesOrderItem, operations, approvalRules = [] }) {
  const { t } = useTranslation();
  const key = `${salesOrder || ""}:${salesOrderItem || ""}`;
  const [state, setState] = useState({ key: "", plans: [], error: "" });
  useEffect(() => {
    if (!salesOrder || !salesOrderItem) return;
    let active = true;
    get("method/erpnext_ui.operation_planning.get_sales_line_schedules", { sales_order: salesOrder, sales_order_item: salesOrderItem })
      .then((response) => { if (active) setState({ key, plans: response.message || [], error: "" }); })
      .catch((error) => { if (active) setState({ key, plans: [], error: error.message }); });
    return () => { active = false; };
  }, [salesOrder, salesOrderItem, key]);
  if (!salesOrder || !salesOrderItem) return null;
  return <section className="mt-4 space-y-2 rounded-md border border-border p-3">
    <h3 className="text-sm font-semibold">{t("operationPlanning.title")}</h3>
    {state.key !== key ? <p className="text-sm text-muted-foreground">{t("common.loading")}</p> : state.error ? <p role="alert" className="text-sm text-destructive">{state.error}</p> : !state.plans.length ? <p className="text-sm text-muted-foreground">{t("operationPlanning.noLinePlan")}</p> : <>
      {state.plans.length > 1 && <p role="alert" className="text-sm text-amber-700">{t("operationPlanning.multipleLinePlans")}</p>}
      {state.plans.map((plan) => <div key={plan.name} className="space-y-2">
        <Link className="text-sm text-primary underline" to={`/projects/view/${encodeURIComponent(project)}/operation-planning/Operation%20Schedule%20Plan/${encodeURIComponent(plan.name)}`}>{plan.name}</Link>
        <div className="divide-y divide-border">{plan.items.map((row, index) => {
          const matches = (operations || []).filter((op) => op.custom_operation_head === row.operation_head);
          const conflict = matches.some((op) => {
            const actual = approvalRules.filter((rule) => rule.operation_row === op.name);
            return !!op.custom_approval_stage || actual.length !== (row.approval_template ? 1 : 0) || (actual[0]?.approval_template || "") !== (row.approval_template || "");
          });
          return <div key={`${row.operation_head}-${index}`} className="space-y-1 py-2 text-sm"><div className="flex flex-wrap justify-between gap-x-3 gap-y-1"><span>{row.operation_head}{row.approval_template ? ` · ${row.approval_template}` : ""}{row.chp ? " · CHP" : ""}</span><span className="text-muted-foreground">{row.start_date} – {row.end_date}</span></div>
            {operations && <p className="text-xs text-muted-foreground">{matches.length ? matches.map((op) => {
              const rules = approvalRules.filter((rule) => rule.operation_row === op.name).map((rule) => rule.approval_template || rule.instruction_snapshot || rule.instruction).filter(Boolean);
              return `${op.operation}${rules.length ? ` (${rules.join(", ")})` : ""}`;
            }).join(" · ") : t("operationPlanning.noMatchingOperation")}</p>}
            {conflict && <p role="alert" className="text-xs text-destructive">{t("operationPlanning.ruleConflict")}</p>}
          </div>;
        })}</div>
        {operations && operations.filter((op) => !plan.items.some((row) => row.operation_head === op.custom_operation_head)).map((op, index) => <p key={op.name || index} className="text-xs text-muted-foreground">{t("operationPlanning.unplannedOperation", { operation: op.operation })}</p>)}
        {!!plan.resources?.length && <div className="text-xs text-muted-foreground"><strong>{t("operationPlanning.resources")}:</strong> {plan.resources.map((row) => [row.operation_head, row.resource_type, row.resource, row.planned_capacity ? `${row.planned_capacity} ${row.capacity_unit || ""}` : ""].filter(Boolean).join(" · ")).join("; ")}</div>}
      </div>)}
    </>}
  </section>;
}
