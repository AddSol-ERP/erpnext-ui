import { useTranslation } from "react-i18next";
import AppModal from "../../../components/AppModal";
import { Button } from "@/components/ui/button";

export default function PlanningReviewDialog({ show, onClose, onConfirm, onCheck, entries, saving, submitAfterSave }) {
  const { t } = useTranslation();
  return <AppModal show={show} onClose={onClose} title={t("planningReview.title")} width="md" bodyClassName="py-6" footer={<><Button type="button" variant="outline" disabled={saving} onClick={onClose}>{t("common.cancel")}</Button><Button type="button" disabled={saving} onClick={onConfirm}>{t(submitAfterSave ? "productionPlanForm.saveAndSubmit" : "bomReview.confirmSave")}</Button></>}>
    <p className="mb-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">{t("planningReview.prompt")}</p>
    <div className="divide-y divide-border">{entries.map((entry) => <div key={entry.id} className="flex items-center justify-between gap-3 py-3"><div><p className="text-sm font-medium">{entry.label}</p><p className={`text-xs ${entry.hasError ? "text-destructive" : entry.populated ? "text-green-700 dark:text-green-400" : "text-muted-foreground"}`}>{entry.hasError ? t("bomReview.needsAttention") : entry.populated === undefined ? t("planningReview.reviewOptions") : t(entry.populated ? "planningReview.detailsAdded" : "planningReview.noneAdded")}</p></div><Button type="button" variant="outline" size="sm" onClick={() => onCheck(entry.id)}>{t("common.add")}</Button></div>)}</div>
  </AppModal>;
}
