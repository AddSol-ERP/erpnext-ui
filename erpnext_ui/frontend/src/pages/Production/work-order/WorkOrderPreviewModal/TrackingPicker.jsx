import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { get } from "../../../../services/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import AppModal from "../../../../components/AppModal";

export default function TrackingPicker({ workOrder, row, item, disabled, onChange }) {
  const { t } = useTranslation();
  const [options, setOptions] = useState(null);
  const [error, setError] = useState("");
  const [scan, setScan] = useState("");
  const [batchScan, setBatchScan] = useState("");
  const [open, setOpen] = useState(false);
  const serials = (row.serial_no || "").split("\n").map((value) => value.trim()).filter(Boolean);
  const requiredQty = Number(row.transfer_qty || Number(row.qty || 0) * Number(row.conversion_factor || 1));
  useEffect(() => {
    let active = true;
    if (!open) return () => { active = false; };
    get("method/erpnext_ui.api.get_project_transfer_tracking_options", { work_order: workOrder, item_code: row.item_code, source_warehouse: row.s_warehouse })
      .then((result) => { if (active) { setOptions(result.message); setError(""); } })
      .catch((e) => { if (active) setError(e.message || t("production.loadFailed")); });
    return () => { active = false; };
  }, [workOrder, row.item_code, row.s_warehouse, t, open]);
  const allowedSerials = (options?.serials || []).filter((serial) => !row.batch_no || serial.batch_no === row.batch_no);
  const addSerial = (value) => {
    const name = value.trim();
    if (!allowedSerials.some((serial) => serial.name === name)) { setError(t("production.serialNotAvailable")); return; }
    if (!serials.includes(name) && serials.length >= requiredQty) { setError(t("production.trackingLimit")); return; }
    if (!serials.includes(name)) onChange({ serial_no: [...serials, name].join("\n") });
    setScan(""); setError("");
  };
  const selectBatch = (name) => {
    const batch = options?.batches?.find((entry) => entry.name === name);
    if (name && (!batch || Number(batch.qty) < requiredQty)) { setError(t("production.batchInsufficient")); return; }
    onChange({ batch_no: name, serial_no: "" }); setError("");
  };
  return <><Button type="button" size="sm" variant="outline" className="h-7 max-w-full text-xs" onClick={() => setOpen(true)}>{t("production.selectTracking")} {serials.length ? `(${serials.length}/${requiredQty})` : row.batch_no ? "✓" : ""}</Button>
    <AppModal show={open} onClose={() => setOpen(false)} title={`${t("production.selectTracking")} · ${row.item_code}`} width="xl" bodyClassName="px-6 py-6" preventOutsideClose footer={<Button onClick={() => setOpen(false)}>{t("common.done")}</Button>}>
      <p className="mb-4 text-sm">{t("production.trackingRequired", { qty: requiredQty, uom: row.stock_uom || row.uom || "" })}</p>
      <div className="grid min-w-0 gap-4 md:grid-cols-2">
        {!!Number(item.has_batch_no) && <div className="min-w-0 space-y-2"><label className="block text-xs font-medium" htmlFor="tracking-batch-select">{t("production.transferBatch")}</label><select id="tracking-batch-select" className="h-9 w-full min-w-0 rounded border border-input bg-background px-2 text-sm" disabled={disabled || !options} value={row.batch_no || ""} onChange={(event) => selectBatch(event.target.value)}><option value="">{t("production.transferBatch")}</option>{row.batch_no && !options?.batches?.some((batch) => batch.name === row.batch_no) && <option value={row.batch_no}>{row.batch_no}</option>}{options?.batches?.map((batch) => <option key={batch.name} value={batch.name}>{batch.name} · {batch.qty}</option>)}</select><Input className="w-full" value={batchScan} disabled={disabled || !options} placeholder={t("production.scanBatch")} onChange={(event) => setBatchScan(event.target.value)} onKeyDown={(event) => { if (event.key !== "Enter") return; event.preventDefault(); const name = batchScan.trim(); if (!options?.batches?.some((batch) => batch.name === name)) { setError(t("production.batchNotAvailable")); return; } selectBatch(name); setBatchScan(""); }} /></div>}
        {!!Number(item.has_serial_no) && <div className="min-w-0 space-y-2"><label className="block text-xs font-medium" htmlFor="tracking-serial-select">{t("production.selectSerial")}</label><select id="tracking-serial-select" className="h-9 w-full min-w-0 rounded border border-input bg-background px-2 text-sm" disabled={disabled || !options} value="" onChange={(event) => addSerial(event.target.value)}><option value="">{t("production.selectSerial")}</option>{allowedSerials.filter((serial) => !serials.includes(serial.name)).map((serial) => <option key={serial.name} value={serial.name}>{serial.name}</option>)}</select><Input className="w-full" value={scan} disabled={disabled || !options} placeholder={t("production.scanOrSelectSerial")} onChange={(event) => setScan(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addSerial(scan); } }} /></div>}
      </div>
      {error && <p role="alert" className="mt-3 text-xs text-destructive">{error}</p>}
      <section className="mt-5"><h3 className="mb-2 text-sm font-semibold">{t("production.selectedTracking")}</h3><div className="max-h-[35vh] overflow-auto rounded-md border border-border"><table className="w-full table-fixed text-sm"><thead className="sticky top-0 bg-muted text-xs text-muted-foreground"><tr><th className="w-32 px-3 py-2 text-start">{t("production.trackingType")}</th><th className="px-3 py-2 text-start">{t("production.trackingNumber")}</th><th className="w-24 px-3 py-2 text-end">{t("production.trackingAction")}</th></tr></thead><tbody>
        {row.batch_no && <tr className="border-t border-border"><td className="px-3 py-2">{t("production.transferBatch")}</td><td className="break-all px-3 py-2">{row.batch_no}</td><td className="px-3 py-2 text-end"><Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange({ batch_no: "", serial_no: "" })}>{t("common.remove")}</Button></td></tr>}
        {serials.map((serial) => <tr key={serial} className="border-t border-border"><td className="px-3 py-2">{t("production.selectSerial")}</td><td className="break-all px-3 py-2">{serial}</td><td className="px-3 py-2 text-end"><Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange({ serial_no: serials.filter((value) => value !== serial).join("\n") })}>{t("common.remove")}</Button></td></tr>)}
        {!row.batch_no && !serials.length && <tr><td colSpan={3} className="px-3 py-4 text-center text-muted-foreground">{t("production.noTrackingSelected")}</td></tr>}
      </tbody></table></div></section>
    </AppModal></>;
}
