import { useTranslation } from "react-i18next";
import AppModal from "../../../components/AppModal";
import { Button } from "@/components/ui/button";

export default function OperationPlanningModal({ onClose, children }) {
  const { t } = useTranslation();
  return <AppModal show onClose={onClose} width="xl" bodyClassName="px-3 py-3 sm:px-4"
    title={t("manufacturing.viewOperationPlanning", { defaultValue: "View Operation Planning" })}
    footer={<Button type="button" onClick={onClose}>{t("common.done")}</Button>}>
    {children}
  </AppModal>;
}
