import { useState } from "react";
import OperationPlanningModal from "../projects/OperationPlanningModal";
import AppModal from "../../../components/AppModal";
import { Button } from "../../../components/ui/button";
import PlanningReviewDialog from "../projects/PlanningReviewDialog";
import PlannedResources from "../projects/PlannedResources.jsx";
import usePlannedResources from "../projects/usePlannedResources";

// Keep metadata-backed fields and the existing document controller intact.
export default function WorkOrderForm({ tabs, doc, errors, renderSection, renderMetadata, actions = [], embedded, header, childMeta, t, reviewAction, onReviewClose, onReviewConfirm, saving }) {
  const [dialog, setDialog] = useState(null);
  const plannedResources = usePlannedResources(doc);
  const fields = tabs.flatMap((tab) => tab.sections.flatMap((section) => section.fields));
  const primaryNames = [...(embedded ? [] : ["naming_series", "project", "company"]), "production_item", "item_name", "bom_no", "qty", "stock_uom", "planned_start_date", "source_warehouse", "wip_warehouse", "fg_warehouse"];
  const operationNames = ["operations", "custom_approval_rules"];
  const known = new Set([...primaryNames, "required_items", "custom_operation_plan_reviewed", ...operationNames]);
  const fieldsFor = (names) => names.flatMap((name) => fields.filter((field) => field.fieldname === name));
  const additional = fields.filter((field) => field.fieldname && !known.has(field.fieldname));
  const groups = [
    { id: "requirements", label: fieldsFor(["required_items"])[0]?.label || t("manufacturing.requiredItems", { defaultValue: "Required Items" }), fields: fieldsFor(["required_items"]), count: (doc.required_items || []).length },
    { id: "operations", label: t("bomForm.operations"), fields: fieldsFor(operationNames), count: (doc.operations || []).filter((row) => row.operation).length },
    { id: "additional", label: t("workOrderForm.additional"), fields: additional },
  ];
  const selected = groups.find((group) => group.id === dialog);
  const late = Number(doc.docstatus) === 1 ? (doc.operations || []).filter((row) => row.custom_preferred_end && row.planned_end_time && Date.parse(String(row.planned_end_time).replace(" ", "T")) > Date.parse(String(row.custom_preferred_end).replace(" ", "T"))) : [];
  const detailGroups = [
    ...(embedded ? [] : [["naming_series", "project", "company"]]),
    ["production_item", "item_name", "bom_no"],
    ["qty", "stock_uom", "planned_start_date"],
    ["source_warehouse", "wip_warehouse", "fg_warehouse"],
  ];
  const detailFields = detailGroups.flatMap((group, index) => [
    ...(index ? [{ fieldtype: "Column Break" }] : []),
    ...fieldsFor(group).map((field) => ({ ...field, workOrderGrid: true })),
  ]);
  const details = { label: t("workOrderForm.details"), headerDivider: true, fields: detailFields, action: <div className="flex max-w-full flex-wrap items-center justify-center gap-2 md:justify-end">{header}{plannedResources.resources.length > 0 && <Button type="button" variant="outline" size="sm" onClick={() => setDialog("plannedResources")}>{t("operationPlanning.resources", { defaultValue: "Planned resources" })} ({plannedResources.resources.length})</Button>}{groups.map((group) => <Button key={group.id} type="button" variant="outline" size="sm" className={group.id === "requirements" ? "border-primary/50 text-primary" : undefined} onClick={() => setDialog(group.id)}>{group.id === "requirements" && group.count > 0 && <span aria-hidden className="size-2 rounded-full bg-primary" />}{group.label}{group.count != null && <span className="text-muted-foreground">({group.count})</span>}{group.fields.some((field) => errors[field.fieldname]) && <span className="text-destructive"> • {t("bomReview.needsAttention")}</span>}</Button>)}</div> };
  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {renderSection(details, "work-order-details", 0, 1, false, true)}
      {(!doc.sales_order || !doc.sales_order_item) && <p className="mx-3 my-2 text-xs text-muted-foreground">{t("operationPlanning.unresolvedSalesLine")}</p>}
      {plannedResources.error && <p role="alert" className="mx-3 my-2 text-xs text-muted-foreground">{t("operationPlanning.plannedResourcesUnavailable", { defaultValue: "The selected operation plan's resources could not be loaded." })}</p>}
      {Number(doc.docstatus) === 0 && renderSection({ label: "", fields: fieldsFor(["custom_operation_plan_reviewed"]) }, "work-order-plan-review", 0, 1, false, true)}
    </div>
    {embedded && <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border px-3 py-2">{actions.map((action, index) => <Button key={`${action.label}-${index}`} type="button" size="sm" variant={action.kind === "forward" ? "default" : "outline"} disabled={action.disabled} onClick={action.onClick}>{action.label}</Button>)}</div>}
    {selected?.id === "operations" && <OperationPlanningModal onClose={() => setDialog(null)}>
      {childMeta["Work Order Operation"]?.some((field) => field.fieldname === "custom_preferred_start") && <p className="px-3 py-2 text-xs text-muted-foreground">{t("manufacturing.operationScheduleHelp")}</p>}
      {late.map((row, index) => <p key={row.name || index} role="status" className="mx-3 my-2 bg-warning/10 px-3 py-2 text-sm">{t("manufacturing.operationEndLate", { operation: row.operation, actual: row.planned_end_time, preferred: row.custom_preferred_end })}</p>)}
      {renderSection({ label: "", fields: selected.fields }, "work-order-dialog-operations", 0, 1, false, true)}
    </OperationPlanningModal>}
    <AppModal show={Boolean(selected && selected.id !== "operations")} onClose={() => setDialog(null)} title={selected?.label || ""} width="xl" bodyClassName="px-3 py-6" footer={<Button type="button" onClick={() => setDialog(null)}>{t("common.close")}</Button>}>
      {selected && selected.id !== "operations" && renderSection({ label: "", fields: selected.fields }, `work-order-dialog-${selected.id}`, 0, 1, false, true)}
      {selected?.id === "additional" && renderMetadata()}
    </AppModal>
    <AppModal show={dialog === "plannedResources"} onClose={() => setDialog(null)} title={t("operationPlanning.resources", { defaultValue: "Planned resources" })} width="lg"><PlannedResources resources={plannedResources.resources} /></AppModal>
    <PlanningReviewDialog show={Boolean(reviewAction) && !selected} onClose={onReviewClose} onConfirm={onReviewConfirm} onCheck={setDialog} saving={saving} submitAfterSave={reviewAction?.submitAfterSave} entries={groups.map((group) => ({ id: group.id, label: group.label, populated: group.count == null ? undefined : group.count > 0, hasError: group.fields.some((field) => errors[field.fieldname]), actionLabel: group.id === "requirements" ? t("manufacturing.reviewRequiredItems", { defaultValue: "Review" }) : undefined, help: group.id === "requirements" ? t("manufacturing.reviewRequiredItemsHelp", { defaultValue: "Review the required items before continuing." }) : undefined }))} />
  </div>;
}
