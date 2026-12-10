import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import AppModal from "../../../../components/AppModal";
import LinkField from "../../../../components/LinkField";
import { FormField } from "../../../../components/FormField";
import { get, post } from "../../../../services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { qcTransferDefaults } from "./qcTransferDefaults";

export default function QcTransferDialog({ show, inspection, inspectionName, onClose, onCreated }) {
  const { t } = useTranslation();
  const [source, setSource] = useState("");
  const [acceptedWarehouse, setAcceptedWarehouse] = useState("");
  const [rejectedWarehouse, setRejectedWarehouse] = useState("");
  const [acceptedQty, setAcceptedQty] = useState("");
  const [rejectedQty, setRejectedQty] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const serial = inspection?.item_serial_no;
  const result = inspection?.status;

  useEffect(() => {
    if (!show) return;
    const defaults = qcTransferDefaults({ item_serial_no: serial, status: result });
    // Initialize each time the dialog opens, without changing a user's edits while it is open.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAcceptedQty(defaults.accepted);
    setRejectedQty(defaults.rejected);
    setError("");
  }, [show, inspection?.name, serial, result]);

  useEffect(() => {
    if (!show) return;
    let cancelled = false;
    get("method/erpnext_ui.quality_inspection.get_quality_inspection_field_config")
      .then((result) => { if (!cancelled && result.message?.pending_inspection_warehouse) setSource((value) => value || result.message.pending_inspection_warehouse); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [show]);

  useEffect(() => {
    if (!show || !source) return;
    let cancelled = false;
    get("method/erpnext_ui.qc_transfer.get_warehouse_defaults", { source_warehouse: source })
      .then(({ message }) => {
        if (cancelled) return;
        setAcceptedWarehouse((value) => value || message?.accepted_warehouse || "");
        setRejectedWarehouse((value) => value || message?.rejected_warehouse || "");
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [show, source]);

  const create = async () => {
    const selectedInspection = inspection?.name || inspectionName;
    if (!selectedInspection) {
      setError(t("quality.qcTransfer.missingInspection"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await post("method/erpnext_ui.qc_transfer.create_transfer_request", {
        inspection: selectedInspection, source_warehouse: source,
        accepted_warehouse: acceptedWarehouse, rejected_warehouse: rejectedWarehouse,
        accepted_qty: acceptedQty, rejected_qty: rejectedQty,
      });
      if (!result.message?.name) throw new Error(t("quality.qcTransfer.failed"));
      onCreated(result.message.name);
    } catch (e) {
      setError(e.message || t("quality.qcTransfer.failed"));
    } finally {
      setBusy(false);
    }
  };

  return <AppModal show={show} onClose={() => { if (!busy) onClose(); }} title={t("quality.qcTransfer.title")} width="lg" bodyClassName="py-6" footer={<><Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("common.cancel")}</Button><Button type="button" disabled={busy} onClick={create}>{t("quality.qcTransfer.create")}</Button></>}>
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("quality.qcTransfer.hint")}</p>
      <p className="text-sm font-medium">{inspection.item_code}{inspection.item_serial_no ? ` · ${inspection.item_serial_no}` : ""}{inspection.batch_no ? ` · ${inspection.batch_no}` : ""}</p>
      <FormField label={t("quality.qcTransfer.source")} required><LinkField doctype="Warehouse" value={source} disabled={busy} filters={{ is_group: 0, disabled: 0 }} onChange={(value) => { setSource(value || ""); setAcceptedWarehouse(""); setRejectedWarehouse(""); }} /></FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={t("quality.qcTransfer.acceptedQty")}><Input type="number" min="0" step="any" value={acceptedQty} disabled={busy} onChange={(e) => setAcceptedQty(e.target.value)} /></FormField>
        <FormField label={t("quality.qcTransfer.acceptedWarehouse")} required={Number(acceptedQty) > 0}><LinkField doctype="Warehouse" value={acceptedWarehouse} disabled={busy} filters={{ is_group: 0, disabled: 0 }} onChange={(value) => setAcceptedWarehouse(value || "")} /></FormField>
        <FormField label={t("quality.qcTransfer.rejectedQty")}><Input type="number" min="0" step="any" value={rejectedQty} disabled={busy} onChange={(e) => setRejectedQty(e.target.value)} /></FormField>
        <FormField label={t("quality.qcTransfer.rejectedWarehouse")} required={Number(rejectedQty) > 0}><LinkField doctype="Warehouse" value={rejectedWarehouse} disabled={busy} filters={{ is_group: 0, disabled: 0 }} onChange={(value) => setRejectedWarehouse(value || "")} /></FormField>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </div>
  </AppModal>;
}
