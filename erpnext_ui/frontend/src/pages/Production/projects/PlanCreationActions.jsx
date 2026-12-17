import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

export default function PlanCreationActions({ disabled, onOpen, onViewPlan, onChangeStart }) {
  const { t } = useTranslation();
  const actions = [
    ["materials", "productionPlanForm.materials"],
    ["materialOptions", "productionPlanForm.materialOptions"],
    ["subassemblies", "productionPlanForm.subassemblies"],
    ["additional", "productionPlanForm.additional"],
  ];
  return <div className="flex max-w-full flex-wrap justify-center gap-2 md:justify-end">{onChangeStart && <Button type="button" variant="ghost" size="sm" onClick={onChangeStart}>{t("manufacturing.changePlanningStart", { defaultValue: "Change source" })}</Button>}{onViewPlan && <Button type="button" variant="outline" size="sm" className="border-primary/50 text-primary" onClick={onViewPlan}><span aria-hidden className="size-2 rounded-full bg-primary" />{t("manufacturing.viewOperationPlanning", { defaultValue: "View Operation Planning" })}</Button>}{!disabled && actions.map(([id, label]) => <Button key={id} type="button" variant="outline" size="sm" onClick={() => onOpen(id)}>{t(label)}</Button>)}</div>;
}
