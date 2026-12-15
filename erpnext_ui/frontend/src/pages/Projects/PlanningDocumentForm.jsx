import { assignmentWarnings, scheduleLinkFilters } from "./operationPlanningContext";
import LinkField from "../../components/LinkField";
import { optionalSectionStatus } from "./optionalSectionStatus";
import AppModal from "../../components/AppModal";
import { Button } from "../../components/ui/button";
import { planningDocumentSections, predesignPreview } from "./planningDocumentLayout";

export default function PlanningDocumentForm({ reviewing, onCancel, onSave, onFieldChange, saving, dialog, setDialog, schedule, tabs, doc, dirty, errors, renderSection, t }) {
  const { main, resources } = planningDocumentSections(tabs, schedule, t);
  const warnings = schedule ? assignmentWarnings(doc) : [];
  const selected = resources.find((section) => section.labelKey === dialog);
  const headerActions = resources.length > 0 && (
    <div className="flex max-w-full flex-wrap gap-2 md:justify-end">
      {resources.map((section) => {
        const table = section.fields.find((field) => field.fieldtype === "Table")?.fieldname;
        const status = optionalSectionStatus(doc[table]?.length && !errors[table] && !warnings.includes(section.labelKey), t);
        return (
          <Button key={section.fieldname} type="button" variant="outline" size="sm"
            className="h-auto min-h-8 whitespace-normal text-start" aria-haspopup="dialog"
            onClick={() => setDialog(section.labelKey)}>
            {section.label}
            <span className={status.className}> • {status.text}</span>
          </Button>
        );
      })}
    </div>
  );

  return (
    <>
      {main.map((section, index) => renderSection(
        index === 0 ? { ...section, headerDivider: true, action: headerActions } : section,
        section.fieldname, 0, 1, false, true,
        dirty && section.fieldname === "section_totals" ? predesignPreview(doc) : undefined,
      ))}
      {reviewing && (
        <AppModal show width="md" title={t("operationPlanning.verifyResources")} bodyClassName="py-6"
          onClose={onCancel} footer={<>
            <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>{t("common.cancel")}</Button>
            <Button type="button" disabled={saving} onClick={onSave}>{t("bomReview.confirmSave")}</Button>
          </>}>
          <div className="divide-y divide-border">
            {schedule && <div className="space-y-2 py-3"><label htmlFor="review-predesign" className="text-sm font-medium">{t("operationPlanning.linkPredesign")}</label><LinkField id="review-predesign" doctype="PreDesign Cost" value={doc.predesign_cost || ""} filters={scheduleLinkFilters("predesign_cost", doc)} onChange={(value) => onFieldChange("predesign_cost", value)} disabled={saving} /><p className="text-xs text-muted-foreground">{t("operationPlanning.linkPredesignHint")}</p></div>}
            {resources.map((section) => {
              const table = section.fields.find((field) => field.fieldtype === "Table")?.fieldname;
              return <div key={section.labelKey} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-sm font-medium">{section.label}</p>
                  <p className="text-xs text-muted-foreground">{t("operationPlanning.assignmentCount", { count: doc[table]?.length || 0 })}</p>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={() => {
                  onCancel();
                  setDialog(section.labelKey);
                }}>{t("common.add")}</Button>
              </div>;
            })}
          </div>
        </AppModal>
      )}
      {selected && (
        <AppModal show onClose={() => setDialog(null)} title={selected.label} width={selected.labelKey === "operationPlanning.operationResources" ? "full" : "xl"}
          bodyClassName="px-5 py-6 sm:px-6"
          footer={<>
            {resources.filter((section) => section !== selected).map((section) => (
              <Button key={section.labelKey} type="button" variant="outline" className="h-auto min-h-9 whitespace-normal"
                onClick={() => setDialog(section.labelKey)}>{section.label}</Button>
            ))}
            <Button type="button" onClick={() => setDialog(null)}>{t("common.close")}</Button>
          </>}>
          {renderSection({ ...selected, label: "" }, selected.fieldname, 0, 1, false, true)}
        </AppModal>
      )}
    </>
  );
}
