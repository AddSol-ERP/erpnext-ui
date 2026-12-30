import { useTranslation } from "react-i18next";
import AppModal from "../../../components/AppModal";
import { Button } from "@/components/ui/button";

export default function PlanningReviewDialog({ show, onClose, onConfirm, onCheck, entries, saving, submitAfterSave, schedule, onViewPlan, operationSource, onOperationSourceChange, children, incomplete, showOperationSource = false }) {
  const { t } = useTranslation();
  return <AppModal show={show} onClose={onClose} title={t("planningReview.title")} width={children ? "xl" : "md"} bodyClassName="py-6" footer={<><Button type="button" variant="outline" disabled={saving} onClick={onClose}>{t("common.cancel")}</Button><Button type="button" disabled={saving || incomplete} onClick={onConfirm}>{t(submitAfterSave ? "productionPlanForm.saveAndSubmit" : "bomReview.confirmSave")}</Button></>}>
    <p className="mb-3 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">{t("planningReview.prompt")}</p>
    {schedule && <div className="mb-4 space-y-3 border-b border-border/60 pb-4">
      {showOperationSource && <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2"><legend className="sr-only">{t("manufacturing.operationSource", { defaultValue: "Operations to use" })}</legend><span aria-hidden className="text-sm font-semibold">{t("manufacturing.operationSource", { defaultValue: "Operations to use" })}</span>
        {[['Operation Plan', t('manufacturing.useOperationPlan', { defaultValue: 'Operation Plan' })], ['BOM', t('manufacturing.useBomOperations', { defaultValue: 'BOM operations' })]].map(([value, label]) => <label key={value} className="flex cursor-pointer items-center gap-2 text-sm"><input type="radio" name="operation-source" value={value} checked={operationSource === value} disabled={saving} onChange={() => onOperationSourceChange(value)} />{label}</label>)}
      </fieldset>}
      {children}
      {!children && <Button type="button" variant="outline" size="sm" onClick={onViewPlan}>{t("manufacturing.viewOperationPlanning", { defaultValue: "View Operation Planning" })}</Button>}
    </div>}
    <div className="divide-y divide-border">{entries.map((entry) => <div key={entry.id} className="flex items-center justify-between gap-3 py-3"><div><p className="text-sm font-medium">{entry.label}</p><p className={`text-xs ${entry.hasError ? "text-destructive" : entry.populated ? "text-success" : "text-muted-foreground"}`}>{entry.hasError ? t("bomReview.needsAttention") : entry.help || (entry.populated === undefined ? t("planningReview.reviewOptions") : t(entry.populated ? "planningReview.detailsAdded" : "planningReview.noneAdded"))}</p></div><Button type="button" variant="outline" size="sm" onClick={() => onCheck(entry.id)}>{entry.actionLabel || t("common.add")}</Button></div>)}</div>
  </AppModal>;
}
