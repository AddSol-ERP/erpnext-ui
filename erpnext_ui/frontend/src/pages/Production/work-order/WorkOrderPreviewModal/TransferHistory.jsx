import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { get } from "../../../../services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Pagination from "../../../../components/Pagination";
import AppModal from "../../../../components/AppModal";

export default function TransferHistory({ workOrder, revision, onStartTransfer, canTransfer, transferBusy }) {
  const { t } = useTranslation();
  const [entries, setEntries] = useState([]);
  const [error, setError] = useState("");
  const [relatedEntries, setRelatedEntries] = useState([]);
  const [relatedUnavailable, setRelatedUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [pageNumber, setPageNumber] = useState(1);
  const [historyBundles, setHistoryBundles] = useState({});

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setHistoryBundles({});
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
        const documents = await Promise.all(all.map(async (entry) => {
          const response = await get(`resource/Stock%20Entry/${encodeURIComponent(entry.name)}`);
          const doc = response.data;
          if (!doc || doc.name !== entry.name || doc.work_order !== workOrder || doc.purpose !== "Material Transfer for Manufacture" || Number(doc.docstatus) === 2 || !Array.isArray(doc.items)) throw new Error(t("production.transferHistoryChanged"));
          return doc;
        }));
        const related = await get("method/erpnext_ui.transfer_history.job_card_transfers", { work_order: workOrder }).then((response) => response.message).catch(() => null);
        const bundleNames = [...new Set([...documents, ...(related?.entries || [])].flatMap((entry) => (entry.items || []).map((item) => item.serial_and_batch_bundle)).filter(Boolean))];
        const bundles = await Promise.all(bundleNames.map(async (name) => {
          try { return [name, (await get(`resource/Serial%20and%20Batch%20Bundle/${encodeURIComponent(name)}`)).data.entries || []]; }
          catch { return [name, null]; }
        }));
        if (active) { setEntries(documents); setRelatedEntries(related?.entries || []); setHistoryBundles(Object.fromEntries(bundles)); setRelatedUnavailable(!related?.available); setError(""); }
      } catch (e) { if (active) { setEntries([]); setError(e.message || t("production.loadFailed")); } }
      finally { if (active) setLoading(false); }
    };
    load();
    return () => { active = false; };
  }, [workOrder, revision, t]);

  const loadEntry = async (name) => (await get(`resource/Stock%20Entry/${encodeURIComponent(name)}`)).data;
  const openEntry = async (name) => {
    setBusy(true); setError("");
    try {
      const entry = await loadEntry(name);
      const related = relatedEntries.find((candidate) => candidate.name === name);
      if (related) {
        const allowed = new Set(related.items.map((item) => item.name));
        entry.items = (entry.items || []).filter((item) => allowed.has(item.name));
        if (!entry.items.length) throw new Error(t("production.transferHistoryChanged"));
      }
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
  const lines = [...entries.map((entry) => ({ ...entry, sourceType: "manufacture" })), ...relatedEntries.map((entry) => ({ ...entry, sourceType: "job_card" }))].flatMap((entry) => (entry.items || []).map((item, index) => ({ entry, item, key: `${entry.sourceType}-${entry.name}-${item.name || index}` })));
  const filtered = lines.filter(({ entry, item }) => [entry.name, item.item_code, item.item_name, item.s_warehouse, item.t_warehouse, item.job_card, item.material_request].filter(Boolean).join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const pageSize = 10;
  const currentPage = Math.min(pageNumber, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  return <section className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{t("production.transferredMaterials")}</h3><div className="flex flex-wrap gap-2">{canTransfer && <Button type="button" size="sm" disabled={transferBusy} onClick={onStartTransfer}>{t("production.transferMaterialAction")}</Button>}<Button type="button" size="sm" variant="outline" disabled={busy || !submitted.length} onClick={printCombined}>{t("production.printCombinedTransfers")}</Button></div></div>
    <p className="text-xs text-muted-foreground">{t("production.transferMaterialHistoryHelp")}</p>
    {relatedUnavailable && <p role="status" className="text-xs text-muted-foreground">{t("production.relatedTransferUnavailable")}</p>}
    <Input value={search} onChange={(event) => { setSearch(event.target.value); setPageNumber(1); }} placeholder={t("production.searchTransferredMaterials")} aria-label={t("production.searchTransferredMaterials")} />
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {loading ? <p className="text-sm text-muted-foreground">{t("common.loading")}</p> : !filtered.length && !error ? <p className="text-sm text-muted-foreground">{search ? t("production.noMatchingTransferredMaterials") : t("production.noTransferHistory")}</p> : filtered.length > 0 && <div className="divide-y divide-border border-y border-border">{visible.map(({ entry, item, key }) => {
      const details = historyBundles[item.serial_and_batch_bundle];
      const batches = [...new Set([item.batch_no, ...(details || []).map((row) => row.batch_no)].filter(Boolean))];
      const serials = [...new Set([...String(item.serial_no || "").split(/[\n,]/).map((value) => value.trim()), ...(details || []).map((row) => row.serial_no)].filter(Boolean))];
      return <article key={key} className="space-y-1.5 py-3 text-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><div className="min-w-0 break-words font-medium [overflow-wrap:anywhere]">{item.item_code || "—"}{item.item_name && item.item_name !== item.item_code && <span className="ms-1 font-normal text-muted-foreground">· {item.item_name}</span>}</div><span className="shrink-0 tabular-nums">{Number(entry.is_return) ? "−" : ""}{Math.abs(Number(item.transfer_qty ?? item.qty ?? 0))} {item.stock_uom || item.uom || ""}</span></div>
      <p className="break-words text-muted-foreground [overflow-wrap:anywhere]">{item.s_warehouse || "—"} → {item.t_warehouse || "—"}</p>
      {batches.length > 0 && <p className="break-words [overflow-wrap:anywhere]"><span className="text-muted-foreground">{t("production.transferBatch")}: </span>{batches.join(", ")}</p>}
      {serials.length > 0 && <p className="break-words [overflow-wrap:anywhere]"><span className="text-muted-foreground">{t("production.serialNumber")}: </span>{serials.join(", ")}</p>}
      {item.serial_and_batch_bundle && details === null && <p role="status" className="break-words text-muted-foreground [overflow-wrap:anywhere]">{t("production.trackingDetailsUnavailable")}: {item.serial_and_batch_bundle}</p>}
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 break-words [overflow-wrap:anywhere]"><button type="button" className="text-primary hover:underline" disabled={busy} onClick={() => openEntry(entry.name)}>{entry.name}</button><span className="text-muted-foreground">{entry.posting_date || "—"}</span><span className="text-muted-foreground">{entry.sourceType === "job_card" ? `${t("production.jobCardTransfer")} · ${item.job_card}` : t("production.manufactureTransfer")}</span><span>{t(Number(entry.docstatus) === 1 ? "production.historySubmitted" : "production.historyDraft")}{Number(entry.is_return) === 1 && <> · {t("production.transferReturn")}</>}</span></div>
    </article>; })}</div>}
    {filtered.length > pageSize && <Pagination currentPage={currentPage} totalPages={Math.ceil(filtered.length / pageSize)} onPageChange={setPageNumber} totalItems={filtered.length} pageSize={pageSize} />}
    {preview && <AppModal show onClose={() => setPreview(null)} title={preview.entry.name} width="xl" footer={<Button type="button" variant="outline" onClick={() => window.open(`/printview?doctype=Stock%20Entry&name=${encodeURIComponent(preview.entry.name)}`, "_blank")}>{t("production.printTransfer")}</Button>}><div className="overflow-auto"><table className="w-full min-w-[450px] text-sm"><thead><tr><th className="p-2 text-start">{t("production.item")}</th><th className="p-2 text-end">{t("production.transferQuantity")}</th><th className="p-2 text-start">{t("production.assignedTracking")}</th></tr></thead><tbody>{(preview.entry.items || []).map((row, index) => {
      const details = preview.bundles[row.serial_and_batch_bundle];
      const serials = [...new Set([...String(row.serial_no || "").split(/[\n,]/).map((value) => value.trim()), ...(details || []).map((entry) => entry.serial_no)].filter(Boolean))];
      const batches = [...new Set([row.batch_no, ...(details || []).map((entry) => entry.batch_no)].filter(Boolean))];
      return <tr key={row.name || index} className="border-t border-border align-top"><td className="p-2">{row.item_code}</td><td className="p-2 text-end">{row.qty} {row.uom}</td><td className="break-all p-2">{row.serial_and_batch_bundle && details === null ? <span role="alert">{t("production.trackingDetailsUnavailable")}: {row.serial_and_batch_bundle}</span> : <>{batches.map((batch) => <div key={batch}>{t("production.transferBatch")}: {batch}</div>)}{serials.map((serial) => <div key={serial}>{t("production.serialNumber")}: {serial}</div>)}{!batches.length && !serials.length && "—"}</>}</td></tr>;
    })}</tbody></table></div></AppModal>}
  </section>;
}
