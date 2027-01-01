import { useState } from "react";
import AppModal from "../../../components/AppModal";
import FormSection from "../../../components/FormSection";
import PlanProducts from "./PlanProducts";
import { Button } from "@/components/ui/button";
import PlanningReviewDialog from "./PlanningReviewDialog";
import OperationScheduleReference from "./OperationScheduleReference";

// Present the populated plan in one view while the document controller retains
// validation, permissions, workflow transitions and all existing field values.
export default function ProductionPlanForm({ tabs, doc, errors, renderSection, renderMetadata, actions, header, onNext, dirty, saving, t, initialDialog, restrictCreationOptions, reviewAction, onReviewClose, onReviewConfirm }) {
  const [dialog, setDialog] = useState(initialDialog === "materialOptions" ? "materials" : ["subassemblies", "additional"].includes(initialDialog) ? initialDialog : null);
  const fields = tabs.flatMap((tab) => tab.sections.flatMap((section) => section.fields));
  const productNames = ["po_items"];
  const materialNames = ["for_warehouse", "include_non_stock_items", "include_subcontracted_items", "consider_minimum_order_qty", "include_safety_stock", "ignore_existing_ordered_qty", "get_items_for_mr", "transfer_materials"];
  const subassemblyNames = ["sub_assembly_items", "combine_sub_items", "sub_assembly_warehouse", "skip_available_sub_assembly_item", "get_sub_assembly_items"];
  const used = new Set([...productNames, "mr_items", ...materialNames, ...subassemblyNames]);
  const fieldsFor = (names) => names.flatMap((name) => fields.filter((field) => field.fieldname === name));
  const groups = [
    { id: "requirements", label: t("productionPlanForm.materials"), fields: fieldsFor(["mr_items"]), count: (doc.mr_items || []).length },
    { id: "materials", label: t("productionPlanForm.materialOptions"), fields: fieldsFor(materialNames) },
    { id: "subassemblies", label: t("productionPlanForm.subassemblies"), fields: fieldsFor(subassemblyNames), count: (doc.sub_assembly_items || []).length },
    { id: "additional", label: t("productionPlanForm.additional"), fields: fields.filter((field) => field.fieldname && !used.has(field.fieldname) && (!restrictCreationOptions || ["posting_date", "naming_series", "combine_items"].includes(field.fieldname))) },
  ];
  const selected = groups.find((group) => group.id === dialog);
  const detailActions = <div className="flex max-w-full flex-wrap justify-center gap-2 md:justify-end">{groups.filter((group) => group.id !== "requirements" && (group.fields.length || group.id === "additional")).map((group) => <Button key={group.id} type="button" variant="outline" size="sm" onClick={() => setDialog(group.id)}>{group.label}{group.count != null && <span className="text-muted-foreground">({group.count})</span>}{group.fields.some((field) => errors[field.fieldname]) && <span className="text-destructive"> • {t("bomReview.needsAttention")}</span>}</Button>)}</div>;

  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <FormSection title={<span className="flex flex-wrap items-baseline gap-x-2 gap-y-1"><span>{t("productionPlanForm.products")}</span>{header && <span className="font-normal text-muted-foreground">· {header}</span>}</span>} hoverable={false} action={detailActions} headerClassName="border-b border-border pb-2" actionClassName="w-full justify-center md:w-auto md:justify-end" className="mb-0 p-2 ring-0">
        <PlanProducts rows={doc.po_items || []} error={errors.po_items} t={t} />
      </FormSection>
      {(doc.po_items || []).filter((row) => row.sales_order && row.sales_order_item).map((row, index) => <OperationScheduleReference key={row.name || `${row.sales_order}-${row.sales_order_item}-${index}`} project={doc.project} salesOrder={row.sales_order} salesOrderItem={row.sales_order_item} savedBom={doc.name && row.custom_operation_source === "Operation Plan" ? row.bom_no : null} selectedPlan={row.custom_operation_schedule_plan} operationSource={row.custom_operation_source} />)}
      {renderSection({ label: "", fields: fieldsFor(["mr_items"]) }, "production-plan-materials", 0, 1, false, true)}
      {Number(doc.docstatus) === 0 && <p role="note" className="mx-3 my-2 bg-muted/60 px-3 py-2 text-sm text-muted-foreground">{t("productionPlanForm.submitRequired")}</p>}
    </div>
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-3 py-2">
      {actions.map((action, index) => <Button key={`${action.label}-${index}`} type="button" size="sm" variant={action.kind === "forward" ? "default" : "outline"} disabled={action.disabled} onClick={action.onClick}>{action.label}</Button>)}
      {Number(doc.docstatus) === 1 && <Button type="button" size="sm" disabled={saving || dirty} onClick={onNext}>{t("productionPlanForm.goToWorkOrder")}</Button>}
    </div>
    <AppModal show={Boolean(selected)} onClose={() => setDialog(null)} title={selected?.label || ""} width="xl" bodyClassName="px-3 py-6" footer={<Button type="button" onClick={() => setDialog(null)}>{t("common.close")}</Button>}>
      {selected && renderSection({ label: "", fields: selected.fields }, `production-plan-dialog-${selected.id}`, 0, 1, false, true)}
      {selected?.id === "additional" && renderMetadata()}
    </AppModal>
    <PlanningReviewDialog show={Boolean(reviewAction) && !selected} onClose={onReviewClose} onConfirm={onReviewConfirm} onCheck={setDialog} saving={saving} submitAfterSave={reviewAction?.submitAfterSave} entries={groups.map((group) => ({ id: group.id, label: group.label, populated: group.count == null ? undefined : group.count > 0, hasError: group.fields.some((field) => errors[field.fieldname]) }))} />
  </div>;
}
