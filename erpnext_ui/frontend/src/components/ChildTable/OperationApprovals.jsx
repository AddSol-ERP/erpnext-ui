import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { FormField } from "../FormField";
import LinkField from "../LinkField";
import { belongsToOperation, selectOperationApproval } from "./operationApprovalSelection";

export default function OperationApprovals({ operation, operations, rules, onChange, onChoiceChange, disabled, embedded = false, compact = false }) {
  const { t } = useTranslation();
  const operationIndex = operations.indexOf(operation) + 1;
  const belongs = (rule) => belongsToOperation(rule, operation, operationIndex);
  const matches = rules.filter(belongs);
  const legacy = matches.filter((rule) => !rule.approval_template);
  const selected = matches.filter((rule) => rule.approval_template);
  const ambiguous = !operation.name && operations.filter((row) => row.operation === operation.operation).length > 1;
  const change = (point, value) => {
    onChoiceChange?.();
    onChange(selectOperationApproval(rules, operation, operationIndex, point, value));
  };
  return <section className={compact ? "grid min-w-0 gap-2 sm:grid-cols-2" : embedded ? "space-y-3" : "mt-4 space-y-3 border-t border-border pt-4"}>
    {!compact && <Link className="text-xs text-primary underline" to="/projects/UI%20Operation%20Approval%20Template">{t("production.manageApprovalRules")}</Link>}
    {[["Before Start", "Before Start Hold Point"], ["After Work", "After Work Hold Point"]].map(([point, label]) => {
      const atPoint = selected.filter((rule) => rule.approval_point === point);
      return <FormField key={point} label={label}>
        <LinkField doctype="UI Operation Approval Template" filters={{ enabled: 1, approval_point: point }} value={atPoint[0]?.approval_template || ""} disabled={disabled || !operation.operation || ambiguous || atPoint.length > 1 || selected.some((rule) => !rule.approval_point)} onChange={(value) => change(point, value)} />
      </FormField>;
    })}
    {ambiguous && <p role="alert" className="text-xs text-muted-foreground sm:col-span-2">{t("production.saveRepeatedOperations")}</p>}
    {selected.some((rule) => !rule.approval_point || selected.filter((other) => other.approval_point === rule.approval_point).length > 1) && <p role="alert" className="text-xs text-muted-foreground sm:col-span-2">{t("production.multipleApprovalRules")}</p>}
    {legacy.map((rule, index) => <p key={rule.name || index} role="note" className="rounded border border-warning/40 bg-warning/10 p-2 text-xs">{t("production.existingLegacyApproval")}: {rule.instruction_snapshot || rule.instruction} · {rule.approval_point} · {rule.approval_role}</p>)}
    {operation.custom_approval_stage && <p role="note" className="rounded border border-warning/40 bg-warning/10 p-2 text-xs">{t("production.existingLegacyApproval")}: {operation.custom_approval_stage} · {operation.custom_approval_role} · {operation.custom_approval_reason}</p>}
  </section>;
}
