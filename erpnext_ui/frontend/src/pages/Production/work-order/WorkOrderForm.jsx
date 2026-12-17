import { useState } from "react";
import AppModal from "../../../components/AppModal";
import { Button } from "../../../components/ui/button";
import PlanningReviewDialog from "../projects/PlanningReviewDialog";
import OperationScheduleReference from "../projects/OperationScheduleReference";

// Keep metadata-backed fields and the existing document controller intact.
export default function WorkOrderForm({ tabs, doc, errors, renderSection, renderMetadata, actions = [], embedded, header, childMeta, t, reviewAction, onReviewClose, onReviewConfirm, saving, onApplyPlannedRule }) {
  const [dialog, setDialog] = useState(null);
  const fields = tabs.flatMap((tab) => tab.sections.flatMap((section) => section.fields));
  const primaryNames = [...(embedded ? [] : ["naming_series", "project", "company"]), "production_item", "item_name", "bom_no", "qty", "stock_uom", "planned_start_date", "source_warehouse", "wip_warehouse", "fg_warehouse"];
  const operationNames = ["operations", "custom_approval_rules"];
  const known = new Set([...primaryNames, "required_items", "custom_operation_plan_reviewed", ...operationNames]);
  const fieldsFor = (names) => names.flatMap((name) => fields.filter((field) => field.fieldname === name));
  const additional = fields.filter((field) => field.fieldname && !known.has(field.fieldname));
  const groups = [
    { id: "requirements", label: t("productionPlanForm.materials"), fields: fieldsFor(["required_items"]), count: (doc.required_items || []).length },
    { id: "operations", label: t("bomForm.operations"), fields: fieldsFor(operationNames), count: (doc.operations || []).filter((row) => row.operation).length },
    { id: "additional", label: t("workOrderForm.additional"), fields: additional },
  ];
  const selected = groups.find((group) => group.id === dialog);
  const late = Number(doc.docstatus) === 1 ? (doc.operations || []).filter((row) => row.custom_preferred_end && row.planned_end_time && Date.parse(String(row.planned_end_time).replace(" ", "T")) > Date.parse(String(row.custom_preferred_end).replace(" ", "T"))) : [];
  const detailFields = primaryNames.flatMap((name) => [
    ...(["production_item", "planned_start_date", "source_warehouse"].includes(name) ? [{ fieldtype: "Column Break" }] : []),
    ...fields.filter((field) => field.fieldname === name),
  ]);
  const details = { label: t("workOrderForm.details"), headerDivider: true, fields: detailFields, action: <div className="flex max-w-full flex-wrap items-center justify-center gap-2 md:justify-end">{header}{groups.filter((group) => group.id !== "requirements").map((group) => <Button key={group.id} type="button" variant="outline" size="sm" onClick={() => setDialog(group.id)}>{group.label}{group.count != null && <span className="text-muted-foreground">({group.count})</span>}{group.fields.some((field) => errors[field.fieldname]) && <span className="text-destructive"> • {t("bomReview.needsAttention")}</span>}</Button>)}</div> };
  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {renderSection(details, "work-order-details", 0, 1, false, true)}
      {(!doc.sales_order || !doc.sales_order_item) && <p className="mx-3 my-2 text-xs text-muted-foreground">{t("operationPlanning.unresolvedSalesLine")}</p>}
      <OperationScheduleReference project={doc.project} salesOrder={doc.sales_order} salesOrderItem={doc.sales_order_item} selectedPlan={doc.custom_operation_schedule_plan} operationSource={doc.custom_operation_source} operations={doc.operations || []} approvalRules={doc.custom_approval_rules || []} onApplyPlannedRule={Number(doc.docstatus) === 0 && !saving ? onApplyPlannedRule : undefined} />
      {Number(doc.docstatus) === 0 && renderSection({ label: "", fields: fieldsFor(["custom_operation_plan_reviewed"]) }, "work-order-plan-review", 0, 1, false, true)}
      {renderSection({ label: "", fields: fieldsFor(["required_items"]) }, "work-order-materials", 0, 1, false, true)}
    </div>
    {embedded && <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border px-3 py-2">{actions.map((action, index) => <Button key={`${action.label}-${index}`} type="button" size="sm" variant={action.kind === "forward" ? "default" : "outline"} disabled={action.disabled} onClick={action.onClick}>{action.label}</Button>)}</div>}
    <AppModal show={Boolean(selected)} onClose={() => setDialog(null)} title={selected?.label || ""} width="xl" bodyClassName="px-3 py-6" footer={<Button type="button" onClick={() => setDialog(null)}>{t("common.close")}</Button>}>
      {selected?.id === "operations" && childMeta["Work Order Operation"]?.some((field) => field.fieldname === "custom_preferred_start") && <p className="px-3 py-2 text-xs text-muted-foreground">{t("manufacturing.operationScheduleHelp")}</p>}
      {selected?.id === "operations" && late.map((row, index) => <p key={row.name || index} role="status" className="mx-3 my-2 bg-warning/10 px-3 py-2 text-sm">{t("manufacturing.operationEndLate", { operation: row.operation, actual: row.planned_end_time, preferred: row.custom_preferred_end })}</p>)}
      {selected && renderSection({ label: "", fields: selected.fields }, `work-order-dialog-${selected.id}`, 0, 1, false, true)}
      {selected?.id === "additional" && renderMetadata()}
    </AppModal>
    <PlanningReviewDialog show={Boolean(reviewAction) && !selected} onClose={onReviewClose} onConfirm={onReviewConfirm} onCheck={setDialog} saving={saving} submitAfterSave={reviewAction?.submitAfterSave} entries={groups.map((group) => ({ id: group.id, label: group.label, populated: group.count == null ? undefined : group.count > 0, hasError: group.fields.some((field) => errors[field.fieldname]) }))} />
  </div>;
}
