import { useState } from "react";
import AppModal from "../../../components/AppModal";
import { Button } from "../../../components/ui/button";
import { operationsEnabled } from "./routing";

// Keep the full document in the controller; only the fields needed for BOM
// definition are displayed here. ERPNext still computes and validates costs.
export default function BomForm({ tabs, renderSection, actions = [], embedded = false, t, doc, errors, reviewOpen, onReviewClose, onReviewSave, onFieldChange, readOnly, saving }) {
  const [dialog, setDialog] = useState(null);
  const fields = tabs.flatMap((tab) => tab.sections.flatMap((section) => section.fields));
  const hasVendorFields = fields.some((field) => field.fieldname === "custom_avl_applicable");
  const groups = [
    { id: "product", label: t("bomPlanning.product"), names: ["project", "company", "item", "quantity", "uom"] },
    { id: "materials", label: t("bomPlanning.materials"), names: ["items"] },
    { id: "operations", label: t("bomForm.operations"), names: ["with_operations", "transfer_material_against", "routing", "operations", "custom_approval_rules"] },
    ...(hasVendorFields ? [{ id: "vendors", label: t("bomForm.approvedVendors"), names: ["custom_avl_applicable", "custom_approved_vendor_files"] }] : []),
    { id: "scrap", label: t("bomForm.scrap"), names: ["scrap_items", "process_loss_percentage", "process_loss_qty"] },
    { id: "exploded", label: t("bomForm.explodedItems"), names: ["exploded_items"] },
  ];
  const inspection = { label: t("bomReview.qualityInspection"), names: ["inspection_required", "quality_inspection_required", "quality_inspection_template"] };
  const pricing = { label: "", names: ["buying_price_list"] };
  const allNames = new Set([...groups.flatMap((group) => group.names), ...inspection.names, ...pricing.names]);
  const operationsAdded = operationsEnabled(doc) && (doc.operations || []).some((row) => row.operation);
  const scrapAdded = (doc.scrap_items || []).some((row) => row.item_code) || Number(doc.process_loss_percentage) > 0 || Number(doc.process_loss_qty) > 0;
  const explodedAdded = (doc.exploded_items || []).some((row) => row.item_code);
  const vendorsAdded = Number(doc.custom_avl_applicable) === 1 && (doc.custom_approved_vendor_files || []).some((row) => row.vendor_file);
  const buttonStatus = (entry) => {
    if (entry.names.some((name) => errors[name])) return { text: t("bomReview.needsAttention"), className: "text-destructive" };
    if (entry.id === "exploded") return { text: t(explodedAdded ? "bomReview.lastSaved" : doc.name ? "bomReview.noSavedItems" : "bomReview.generatedAfterSave"), className: "text-muted-foreground" };
    const added = entry.id === "operations" ? operationsAdded : entry.id === "vendors" ? vendorsAdded : scrapAdded;
    return { text: t(added ? "bomReview.added" : "bomReview.checkIfNeeded"), className: added ? "text-green-700 dark:text-green-400" : "text-amber-700 dark:text-amber-400" };
  };
  // Site-specific mandatory fields can still be corrected if validation needs
  // them, without exposing unrelated settings on every BOM.
  const requiredFields = fields.filter((field) => errors[field.fieldname] && !allNames.has(field.fieldname));
  const sectionFor = (group) => ({ label: group.label,
    ...(group.id === "product" ? { headerDivider: true, action: <div className="flex max-w-full flex-wrap justify-center gap-2 md:justify-end">
      {groups.slice(2).map((entry) => {
        const indicator = buttonStatus(entry);
        return <Button key={entry.id} type="button" variant="outline" size="sm" onClick={() => setDialog(entry.id)}>{entry.label}<span className={indicator.className}> • {indicator.text}</span></Button>;
      })}
    </div> } : {}),
    fields: group.names.flatMap((name) => [
    ...(group.id === "product" && name === "item" ? [{ fieldtype: "Column Break" }] : []),
    ...fields.filter((field) => field.fieldname === name),
  ]) });
  const count = (rows, key) => (rows || []).filter((row) => row[key]).length;
  const status = {
    operations: operationsEnabled(doc) ? t("bomReview.operationRows", { count: count(doc.operations, "operation") }) : t("bomReview.operationsDisabled"),
    scrap: t("bomReview.scrapRows", { count: count(doc.scrap_items, "item_code") }),
    exploded: doc.name ? t("bomReview.explodedRows", { count: count(doc.exploded_items, "item_code") }) : t("bomReview.explodedAfterSave"),
    vendors: Number(doc.custom_avl_applicable) === 1 ? t("bomReview.vendorFiles", { count: count(doc.custom_approved_vendor_files, "vendor_file") }) : t("bomReview.vendorNotEnabled"),
  };
  const selected = groups.find((group) => group.id === dialog);
  const openSection = (id) => setDialog(id);

  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {groups.slice(0, 2).map((group) => renderSection(sectionFor(group), `bom-main-${group.id}`, 0, 1, false, true))}
      {requiredFields.length > 0 && renderSection({ label: t("bomReview.requiredDetails"), fields: requiredFields }, "bom-required-details", 0, 1, false, true)}
    </div>
    {embedded && <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border px-3 py-2">
      {actions.map((action, index) => <Button key={`${action.label}-${index}`} type="button" size="sm" variant={action.kind === "forward" ? "default" : "outline"} disabled={action.disabled} onClick={action.onClick}>{action.label}</Button>)}
    </div>}
    <AppModal show={Boolean(selected)} onClose={() => setDialog(null)} title={selected?.label || ""} width="xl" bodyClassName="px-3 py-6" footer={<Button type="button" onClick={() => setDialog(null)}>{t("common.close")}</Button>}>
      {selected && renderSection({ ...sectionFor(selected), label: "" }, `bom-dialog-${selected.id}`, 0, 1, false, true)}
    </AppModal>
    <AppModal show={reviewOpen && !selected} onClose={onReviewClose} title={t("bomReview.title")} width="md" bodyClassName="py-6" footer={<><Button type="button" variant="outline" onClick={onReviewClose} disabled={saving}>{t("common.cancel")}</Button><Button type="button" onClick={onReviewSave} disabled={saving}>{t("bomReview.confirmSave")}</Button></>}>
      <p className="mb-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">{t(hasVendorFields ? "bomReview.considerSectionsWithVendors" : "bomReview.considerSections")}</p>
      {renderSection(sectionFor(inspection), "bom-review-inspection", 0, 1, false, true)}
      <div className="border-t border-border px-3 py-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={doc.rm_cost_as_per === "Price List"} disabled={readOnly || saving} onChange={(event) => onFieldChange("rm_cost_as_per", event.target.checked ? "Price List" : "Valuation Rate")} />{t("bomReview.usePriceList")}</label>
        {doc.rm_cost_as_per === "Price List" && renderSection(sectionFor(pricing), "bom-review-pricing", 0, 1, false, true)}
      </div>
      <div className="divide-y divide-border">{groups.slice(2).map((group) => <div key={group.id} className="flex items-center justify-between gap-3 py-3"><div><p className="text-sm font-medium">{group.label}</p><p className="text-xs text-muted-foreground">{status[group.id]}</p></div><Button type="button" variant="outline" size="sm" onClick={() => openSection(group.id)}>{t("common.add")}</Button></div>)}</div>
    </AppModal>
  </div>;
}
