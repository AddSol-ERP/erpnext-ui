import { useState } from "react";
import { useTranslation } from "react-i18next";
import AppModal from "../../../components/AppModal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function CuttingPlanAttachmentDialog({ show, onClose, onSave, saving }) {
  const { t } = useTranslation();
  const [file, setFile] = useState(null);
  const close = () => { if (!saving) { setFile(null); onClose(); } };
  return <AppModal show={show} onClose={close} title={t("production.cuttingAttachmentTitle")}
    footer={<><Button type="button" variant="outline" disabled={saving} onClick={close}>{t("common.cancel")}</Button><Button type="button" disabled={!file || saving} onClick={() => onSave(file)}>{t(saving ? "common.saving" : "common.save")}</Button></>}>
    <label className="space-y-2 text-sm"><span className="block">{t("production.cuttingAttachmentRequired")}</span><Input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.dwg,.dxf,.step,.stp" disabled={saving} onChange={(event) => setFile(event.target.files?.[0] || null)} /></label>
  </AppModal>;
}
