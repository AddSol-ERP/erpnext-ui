import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { FormField } from "../FormField";
import LinkField from "../LinkField";

export default function OperationApprovals({ operation, operations, rules, onChange, onChoiceChange, disabled, embedded = false }) {
  const { t } = useTranslation();
  const operationIndex = operations.indexOf(operation) + 1;
  const belongs = (rule) => operation.name && rule.operation_row ? rule.operation_row === operation.name :
    !rule.operation_row && rule.operation === operation.operation &&
    (rule.operation_row_index ? Number(rule.operation_row_index) === operationIndex : true);
  const matches = rules.filter(belongs);
  const legacy = matches.filter((rule) => !rule.approval_template);
  const selected = matches.filter((rule) => rule.approval_template);
  const ambiguous = !operation.name && operations.filter((row) => row.operation === operation.operation).length > 1;
  const change = (value) => {
    const remaining = rules.filter((rule) => !belongs(rule) || !rule.approval_template);
    if (value) remaining.push({ operation: operation.operation, operation_row: operation.name || "", operation_row_index: operation.name ? 0 : operationIndex, approval_template: value });
    onChoiceChange?.();
    onChange(remaining);
  };
  return <section className={embedded ? "space-y-3" : "mt-4 space-y-3 border-t border-border pt-4"}>
    <Link className="text-xs text-primary underline" to="/projects/UI%20Operation%20Approval%20Template">{t("production.manageApprovalRules")}</Link>
    <FormField label={t("production.approvalRule")}>
      <LinkField doctype="UI Operation Approval Template" filters={{ enabled: 1 }} value={selected[0]?.approval_template || ""} disabled={disabled || !operation.operation || ambiguous || selected.length > 1} onChange={change} />
    </FormField>
    {ambiguous && <p role="alert" className="text-xs text-muted-foreground">{t("production.saveRepeatedOperations")}</p>}
    {selected[0]?.approval_point && <p className="text-xs text-muted-foreground">{selected[0].approval_point} · {selected[0].approval_role}{Number(selected[0].attachment_required) === 1 ? ` · ${t("production.approvalAttachmentRequired")}` : ""}</p>}
    {selected.length > 1 && <p role="alert" className="text-xs text-muted-foreground">{t("production.multipleApprovalRules")}</p>}
    {legacy.map((rule, index) => <p key={rule.name || index} role="note" className="rounded border border-warning/40 bg-warning/10 p-2 text-xs">{t("production.existingLegacyApproval")}: {rule.instruction_snapshot || rule.instruction} · {rule.approval_point} · {rule.approval_role}</p>)}
    {operation.custom_approval_stage && <p role="note" className="rounded border border-warning/40 bg-warning/10 p-2 text-xs">{t("production.existingLegacyApproval")}: {operation.custom_approval_stage} · {operation.custom_approval_role} · {operation.custom_approval_reason}</p>}
  </section>;
}
