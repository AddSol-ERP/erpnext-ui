import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

export default function PlanCreationActions({ disabled, onOpen }) {
  const { t } = useTranslation();
  const actions = [
    ["materials", "productionPlanForm.materials"],
    ["materialOptions", "productionPlanForm.materialOptions"],
    ["subassemblies", "productionPlanForm.subassemblies"],
    ["additional", "productionPlanForm.additional"],
  ];
  return <div className="flex max-w-full flex-wrap justify-center gap-2 md:justify-end">{actions.map(([id, label]) => <Button key={id} type="button" variant="outline" size="sm" disabled={disabled} onClick={() => onOpen(id)}>{t(label)}</Button>)}</div>;
}
