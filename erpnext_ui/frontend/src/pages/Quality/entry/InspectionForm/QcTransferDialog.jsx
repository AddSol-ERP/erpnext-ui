import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import AppModal from "../../../../components/AppModal";
import LinkField from "../../../../components/LinkField";
import { FormField } from "../../../../components/FormField";
import { get, post } from "../../../../services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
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
  const [related, setRelated] = useState([]);
  const [selected, setSelected] = useState([]);
  const [relatedError, setRelatedError] = useState("");
  const [relatedLoading, setRelatedLoading] = useState(false);
  const serial = inspection?.item_serial_no;
  const result = inspection?.status;

  useEffect(() => {
    if (!show || !inspection?.name || !inspection?.item_serial_no) return;
    let cancelled = false;
    // Reset the picker when its external inspection or dialog state changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRelatedLoading(true);
    setRelated([]);
    setSelected([]);
    setRelatedError("");
    get("method/erpnext_ui.qc_transfer.get_related_serial_inspections", { inspection: inspection.name })
      .then(({ message }) => { if (!cancelled) { const rows = message?.rows || []; setRelated(rows); setSelected(rows.some((row) => row.name === inspection.name) ? [inspection.name] : []); } })
      .catch(() => { if (!cancelled) setRelatedError(t("quality.qcTransfer.relatedFailed", { defaultValue: "Could not load eligible serial inspections. Close and try again." })); })
      .finally(() => { if (!cancelled) setRelatedLoading(false); });
    return () => { cancelled = true; };
  }, [show, inspection?.name, inspection?.item_serial_no, t]);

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
    const selectedInspection = serial ? selected[0] : inspection?.name || inspectionName;
    if (!selectedInspection) {
      setError(t("quality.qcTransfer.missingInspection"));
      return;
    }
    const selectedRow = related.find((row) => row.name === selectedInspection);
    const singleDefaults = selectedInspection !== inspection?.name && selectedRow
      ? qcTransferDefaults({ item_serial_no: selectedRow.item_serial_no, status: selectedRow.status })
      : { accepted: acceptedQty, rejected: rejectedQty };
    setBusy(true);
    setError("");
    try {
      const bulk = selected.length > 1;
      const result = await post(bulk ? "method/erpnext_ui.qc_transfer.create_bulk_transfer_request" : "method/erpnext_ui.qc_transfer.create_transfer_request", bulk ? {
        inspections: selected, source_warehouse: source, accepted_warehouse: acceptedWarehouse, rejected_warehouse: rejectedWarehouse,
      } : {
        inspection: selectedInspection, source_warehouse: source,
        accepted_warehouse: acceptedWarehouse, rejected_warehouse: rejectedWarehouse,
        accepted_qty: singleDefaults.accepted, rejected_qty: singleDefaults.rejected,
      });
      if (!result.message?.name) throw new Error(t("quality.qcTransfer.failed"));
      onCreated(result.message.name);
    } catch (e) {
      setError(e.message || t("quality.qcTransfer.failed"));
    } finally {
      setBusy(false);
    }
  };

  return <AppModal show={show} onClose={() => { if (!busy) onClose(); }} title={t("quality.qcTransfer.title")} width="lg" bodyClassName="py-6" footer={<><Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("common.cancel")}</Button><Button type="button" disabled={busy || (serial && (relatedLoading || Boolean(relatedError) || !selected.length))} onClick={create}>{t("quality.qcTransfer.create")}</Button></>}>
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("quality.qcTransfer.hint")}</p>
      <p className="text-sm font-medium">{inspection.item_code}{inspection.item_serial_no ? ` · ${inspection.item_serial_no}` : ""}{inspection.batch_no ? ` · ${inspection.batch_no}` : ""}</p>
      {serial ? <FormField label={t("quality.qcTransfer.selectInspections", { defaultValue: "Serial numbers to transfer" })}>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 text-xs text-muted-foreground">
          <span>{t("quality.qcTransfer.selectedCount", { count: selected.length, defaultValue: "{count} selected" })}</span>
          <Button type="button" variant="ghost" size="sm" disabled={busy || relatedLoading || !related.length} onClick={() => setSelected(related.map((row) => row.name))}>{t("quality.qcTransfer.selectAll", { defaultValue: "Select all" })}</Button>
        </div>
        <div className="max-h-48 overflow-y-auto rounded-md border" tabIndex={0}>
          {relatedLoading ? <p className="p-3 text-sm text-muted-foreground">{t("common.loading")}</p> : !related.length && !relatedError ? <p className="p-3 text-sm text-muted-foreground">{t("quality.qcTransfer.noEligibleSerials", { defaultValue: "No eligible serial inspections remain for this item and reference." })}</p> : null}
          {related.map((row) => <label key={row.name} className="flex min-h-10 items-center gap-3 px-3 py-2 text-sm hover:bg-muted">
            <Checkbox checked={selected.includes(row.name)} disabled={busy} onCheckedChange={(checked) => setSelected((current) => checked ? [...current, row.name] : current.filter((name) => name !== row.name))} />
            <span className="min-w-0 flex-1 break-all">{row.item_serial_no}</span><span className="text-xs text-muted-foreground">{row.status}</span>
          </label>)}
        </div>
      </FormField> : null}
      {relatedError ? <p role="status" className="text-sm text-muted-foreground">{relatedError}</p> : null}
      <FormField label={t("quality.qcTransfer.source")} required><LinkField doctype="Warehouse" value={source} disabled={busy} filters={{ is_group: 0, disabled: 0 }} onChange={(value) => { setSource(value || ""); setAcceptedWarehouse(""); setRejectedWarehouse(""); }} /></FormField>
      {selected.length > 1 ? <p className="text-sm text-muted-foreground">{t("quality.qcTransfer.bulkHint", { defaultValue: "Each serial will be sent to the warehouse for its inspection result." })}</p> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        {selected.length <= 1 && (!serial || selected[0] === inspection.name) ? <FormField label={t("quality.qcTransfer.acceptedQty")}><Input type="number" min="0" step="any" value={acceptedQty} disabled={busy} onChange={(e) => setAcceptedQty(e.target.value)} /></FormField> : null}
        <FormField label={t("quality.qcTransfer.acceptedWarehouse")} required={serial ? related.some((row) => selected.includes(row.name) && row.status === "Accepted") : Number(acceptedQty) > 0}><LinkField doctype="Warehouse" value={acceptedWarehouse} disabled={busy} filters={{ is_group: 0, disabled: 0 }} onChange={(value) => setAcceptedWarehouse(value || "")} /></FormField>
        {selected.length <= 1 && (!serial || selected[0] === inspection.name) ? <FormField label={t("quality.qcTransfer.rejectedQty")}><Input type="number" min="0" step="any" value={rejectedQty} disabled={busy} onChange={(e) => setRejectedQty(e.target.value)} /></FormField> : null}
        <FormField label={t("quality.qcTransfer.rejectedWarehouse")} required={serial ? related.some((row) => selected.includes(row.name) && row.status === "Rejected") : Number(rejectedQty) > 0}><LinkField doctype="Warehouse" value={rejectedWarehouse} disabled={busy} filters={{ is_group: 0, disabled: 0 }} onChange={(value) => setRejectedWarehouse(value || "")} /></FormField>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </div>
  </AppModal>;
}
