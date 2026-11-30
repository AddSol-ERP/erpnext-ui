import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { get } from "../../../../services/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export default function TrackingPicker({ workOrder, row, item, disabled, onChange }) {
  const { t } = useTranslation();
  const [options, setOptions] = useState(null);
  const [error, setError] = useState("");
  const [scan, setScan] = useState("");
  const [batchScan, setBatchScan] = useState("");
  const serials = (row.serial_no || "").split("\n").map((value) => value.trim()).filter(Boolean);
  useEffect(() => {
    let active = true;
    get("method/erpnext_ui.api.get_project_transfer_tracking_options", { work_order: workOrder, item_code: row.item_code, source_warehouse: row.s_warehouse })
      .then((result) => { if (active) { setOptions(result.message); setError(""); } })
      .catch((e) => { if (active) setError(e.message || t("production.loadFailed")); });
    return () => { active = false; };
  }, [workOrder, row.item_code, row.s_warehouse, t]);
  const allowedSerials = (options?.serials || []).filter((serial) => !row.batch_no || serial.batch_no === row.batch_no);
  const addSerial = (value) => {
    const name = value.trim();
    if (!allowedSerials.some((serial) => serial.name === name)) { setError(t("production.serialNotAvailable")); return; }
    if (!serials.includes(name)) onChange({ serial_no: [...serials, name].join("\n") });
    setScan(""); setError("");
  };
  return <div className="flex min-w-0 flex-1 flex-wrap items-start gap-2">
    {!!Number(item.has_batch_no) && <label className="text-xs"><span className="sr-only">{t("production.transferBatch")}</span><select aria-label={t("production.transferBatch")} className="h-7 max-w-48 rounded border border-input bg-background px-1 text-xs" disabled={disabled || !options} value={row.batch_no || ""} onChange={(event) => onChange({ batch_no: event.target.value, serial_no: "" })}><option value="">{t("production.transferBatch")}</option>{row.batch_no && !options?.batches?.some((batch) => batch.name === row.batch_no) && <option value={row.batch_no}>{row.batch_no}</option>}{options?.batches?.map((batch) => <option key={batch.name} value={batch.name}>{batch.name} · {batch.qty}</option>)}</select></label>}
    {!!Number(item.has_batch_no) && <Input className="h-7 w-36 text-xs" value={batchScan} disabled={disabled || !options} placeholder={t("production.scanBatch")} onChange={(event) => setBatchScan(event.target.value)} onKeyDown={(event) => { if (event.key !== "Enter") return; event.preventDefault(); const name = batchScan.trim(); if (!options?.batches?.some((batch) => batch.name === name)) { setError(t("production.batchNotAvailable")); return; } onChange({ batch_no: name, serial_no: "" }); setBatchScan(""); setError(""); }} />}
    {!!Number(item.has_serial_no) && <div className="min-w-48 flex-1 space-y-1"><div className="flex gap-1"><Input className="h-7 text-xs" value={scan} disabled={disabled || !options} placeholder={t("production.scanOrSelectSerial")} onChange={(event) => setScan(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addSerial(scan); } }} /><select aria-label={t("production.selectSerial")} className="h-7 max-w-36 rounded border border-input bg-background px-1 text-xs" disabled={disabled || !options} value="" onChange={(event) => addSerial(event.target.value)}><option value="">{t("production.selectSerial")}</option>{allowedSerials.filter((serial) => !serials.includes(serial.name)).map((serial) => <option key={serial.name} value={serial.name}>{serial.name}</option>)}</select></div>{serials.length > 0 && <div className="flex flex-wrap gap-1">{serials.map((serial) => <span key={serial} className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-xs">{serial}<Button type="button" variant="ghost" size="icon-sm" className="h-4 w-4" disabled={disabled} aria-label={`${t("common.remove")} ${serial}`} onClick={() => onChange({ serial_no: serials.filter((value) => value !== serial).join("\n") })}>×</Button></span>)}</div>}</div>}
    {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
  </div>;
}
