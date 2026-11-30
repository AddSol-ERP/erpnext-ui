import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { get } from "../../../../services/api";
import { Button } from "@/components/ui/button";
import AppModal from "../../../../components/AppModal";

export default function TransferHistory({ workOrder, revision }) {
  const { t } = useTranslation();
  const [entries, setEntries] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const all = [];
        let page;
        do {
          const response = await get("resource/Stock Entry", {
            fields: JSON.stringify(["name", "docstatus", "posting_date", "is_return"]),
            filters: JSON.stringify([["work_order", "=", workOrder], ["purpose", "=", "Material Transfer for Manufacture"], ["docstatus", "!=", 2]]),
            order_by: "posting_date desc, creation desc", limit_start: all.length, limit_page_length: 100,
          });
          page = response.data || [];
          all.push(...page);
        } while (page.length === 100);
        if (active) { setEntries(all); setError(""); }
      } catch (e) { if (active) { setEntries([]); setError(e.message || t("production.loadFailed")); } }
    };
    load();
    return () => { active = false; };
  }, [workOrder, revision, t]);

  const loadEntry = async (name) => (await get(`resource/Stock%20Entry/${encodeURIComponent(name)}`)).data;
  const openEntry = async (name) => {
    setBusy(true); setError("");
    try {
      const entry = await loadEntry(name);
      const names = [...new Set((entry.items || []).map((row) => row.serial_and_batch_bundle).filter(Boolean))];
      const bundles = await Promise.all(names.map(async (bundle) => {
        try { return [bundle, (await get(`resource/Serial%20and%20Batch%20Bundle/${encodeURIComponent(bundle)}`)).data.entries || []]; }
        catch { return [bundle, null]; }
      }));
      setPreview({ entry, bundles: Object.fromEntries(bundles) });
    } catch (e) { setError(e.message || t("production.loadFailed")); }
    finally { setBusy(false); }
  };
  const printCombined = async () => {
    const target = window.open("", "_blank");
    if (!target) { setError(t("production.printPopupBlocked")); return; }
    setBusy(true); setError("");
    try {
      const docs = await Promise.all(entries.filter((entry) => Number(entry.docstatus) === 1).map((entry) => loadEntry(entry.name)));
      if (docs.some((entry) => Number(entry.docstatus) !== 1 || entry.work_order !== workOrder || entry.purpose !== "Material Transfer for Manufacture" || !Array.isArray(entry.items))) throw new Error(t("production.transferHistoryChanged"));
      const bundleNames = [...new Set(docs.flatMap((entry) => (entry.items || []).map((item) => item.serial_and_batch_bundle)).filter(Boolean))];
      const bundleResults = await Promise.all(bundleNames.map(async (name) => [name, (await get(`resource/Serial%20and%20Batch%20Bundle/${encodeURIComponent(name)}`)).data.entries || []]));
      const bundles = Object.fromEntries(bundleResults);
      const document = target.document;
      document.title = `${t("production.combinedTransfers")} · ${workOrder}`;
      const style = document.createElement("style");
      style.textContent = "body{font:13px sans-serif;margin:24px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #bbb;padding:6px;text-align:left;overflow-wrap:anywhere}th{background:#eee} .num{text-align:right}";
      document.head.appendChild(style);
      const title = document.createElement("h2"); title.textContent = t("production.combinedTransfers"); document.body.appendChild(title);
      const context = document.createElement("p"); context.textContent = `${workOrder} · ${t("production.transferReportNote")}`; document.body.appendChild(context);
      const table = document.createElement("table"); const header = table.insertRow();
      for (const label of [t("production.stockEntry"), t("production.item"), t("production.materialAndWarehouse"), t("production.transferQuantity"), t("production.assignedTracking")]) { const cell = document.createElement("th"); cell.textContent = label; header.appendChild(cell); }
      for (const entry of docs) for (const item of entry.items || []) {
        const row = table.insertRow();
        const details = bundles[item.serial_and_batch_bundle] || [];
        const batch = [...new Set([item.batch_no, ...details.map((value) => value.batch_no)].filter(Boolean))];
        const serial = [...new Set([...String(item.serial_no || "").split(/[\n,]/).map((value) => value.trim()), ...details.map((value) => value.serial_no)].filter(Boolean))];
        const tracking = [...batch.map((value) => `${t("production.transferBatch")}: ${value}`), ...serial.map((value) => `${t("production.serialNumber")}: ${value}`)].join(", ") || "—";
        const values = [entry.name + (Number(entry.is_return) ? ` · ${t("production.transferReturn")}` : ""), item.item_code, item.s_warehouse || "—", `${Number(entry.is_return) ? "−" : ""}${Math.abs(Number(item.transfer_qty ?? item.qty ?? 0))} ${item.stock_uom || item.uom || ""}`, tracking];
        values.forEach((value, index) => { const cell = row.insertCell(); cell.textContent = value; if (index === 3) cell.className = "num"; });
      }
      document.body.appendChild(table); target.focus(); target.print();
    } catch (e) { target.close(); setError(e.message || t("production.loadFailed")); }
    finally { setBusy(false); }
  };
  const submitted = entries.filter((entry) => Number(entry.docstatus) === 1);
  return <section className="space-y-2 border-t border-border pt-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{t("production.transferHistory")} ({entries.length})</h3><Button type="button" size="sm" variant="outline" disabled={busy || !submitted.length} onClick={printCombined}>{t("production.printCombinedTransfers")}</Button></div>
    <p className="text-xs text-muted-foreground">{t("production.transferReportNote")}</p>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {!entries.length && !error ? <p className="text-xs text-muted-foreground">{t("production.noTransferHistory")}</p> : <div className="max-h-48 overflow-auto rounded border border-border"><table className="w-full text-xs"><thead className="sticky top-0 bg-muted text-muted-foreground"><tr><th className="p-2 text-start">{t("production.stockEntry")}</th><th className="p-2 text-start">{t("common.status")}</th><th className="p-2 text-start">{t("production.transferDate")}</th></tr></thead><tbody>{entries.map((entry) => <tr key={entry.name} className="border-t border-border"><td className="p-2"><button type="button" className="text-primary hover:underline" disabled={busy} onClick={() => openEntry(entry.name)}>{entry.name}</button>{Number(entry.is_return) === 1 && <span className="ms-1 text-muted-foreground">· {t("production.transferReturn")}</span>}</td><td className="p-2">{t(Number(entry.docstatus) === 1 ? "production.historySubmitted" : "production.historyDraft")}</td><td className="p-2">{entry.posting_date || "—"}</td></tr>)}</tbody></table></div>}
    {preview && <AppModal show onClose={() => setPreview(null)} title={preview.entry.name} width="xl" footer={<Button type="button" variant="outline" onClick={() => window.open(`/printview?doctype=Stock%20Entry&name=${encodeURIComponent(preview.entry.name)}`, "_blank")}>{t("production.printTransfer")}</Button>}><div className="overflow-auto"><table className="w-full min-w-[450px] text-sm"><thead><tr><th className="p-2 text-start">{t("production.item")}</th><th className="p-2 text-end">{t("production.transferQuantity")}</th><th className="p-2 text-start">{t("production.assignedTracking")}</th></tr></thead><tbody>{(preview.entry.items || []).map((row, index) => {
      const details = preview.bundles[row.serial_and_batch_bundle];
      const serials = [...new Set([...String(row.serial_no || "").split(/[\n,]/).map((value) => value.trim()), ...(details || []).map((entry) => entry.serial_no)].filter(Boolean))];
      const batches = [...new Set([row.batch_no, ...(details || []).map((entry) => entry.batch_no)].filter(Boolean))];
      return <tr key={row.name || index} className="border-t border-border align-top"><td className="p-2">{row.item_code}</td><td className="p-2 text-end">{row.qty} {row.uom}</td><td className="break-all p-2">{row.serial_and_batch_bundle && details === null ? <span role="alert">{t("production.trackingDetailsUnavailable")}: {row.serial_and_batch_bundle}</span> : <>{batches.map((batch) => <div key={batch}>{t("production.transferBatch")}: {batch}</div>)}{serials.map((serial) => <div key={serial}>{t("production.serialNumber")}: {serial}</div>)}{!batches.length && !serials.length && "—"}</>}</td></tr>;
    })}</tbody></table></div></AppModal>}
  </section>;
}
