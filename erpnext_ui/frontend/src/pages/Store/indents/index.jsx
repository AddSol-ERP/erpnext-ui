import { useNavigate } from "react-router-dom";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useHeader } from "../../../context/HeaderContext";
import { getMethod, post } from "../../../services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "../../../components/List/StatusBadge";
import AppModal from "../../../components/AppModal";
import Pagination from "../../../components/Pagination";
import ListLayout from "../../../components/ListLayout";
import ActionBar from "../../../components/ActionBar";
import ItemQrScanner from "../../../components/ItemQrScanner";
import { addRequestScan } from "./scanTracking";
import { issueErrorDetails } from "./issueError";
import StockAvailability from "./StockAvailability";
import { matchesRequestReferences } from "./queueFilters";
import { localDateISO, localTimeHHMM } from "../../../utils/localDateTime";

/**
 * The store keeper's side of an indent: everything raised by others that is
 * still owed material.
 *
 * Outstanding quantity is `stock_qty - ordered_qty` per item, computed
 * server-side by `erpnext_ui.api.get_indent_queue`. This page deliberately does
 * **not** re-derive it — see MEMORY.md §3.7 for why `received_qty` is the wrong
 * field here.
 *
 * Handing material over goes through ERPNext's own
 * `material_request.make_stock_entry`, which maps purpose, warehouses and the
 * material_request / material_request_item linkage, and pre-fills each line with
 * the outstanding quantity. We let the store keeper lower a quantity for a
 * partial issue and then review the draft Stock Entry, rather than assembling a Stock Entry by
 * hand — the `Stock Entry` `on_submit` hook is what keeps the indent's
 * progress honest.
 */

function statusOf(request) {
  if (request.status === "Stopped") return { label: "Stopped", tone: "danger" };
  if (request.per_ordered >= 100) return { label: "Complete", tone: "complete" };
  return { label: request.status || "Submitted", tone: "pending" };
}

export default function IndentQueue() {
  const navigate = useNavigate();
  const { setHeader } = useHeader();
  const { t } = useTranslation();

  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [queueError, setQueueError] = useState(null);
  const [issueFailure, setIssueFailure] = useState(null);
  const [notice, setNotice] = useState("");
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [itemSearch, setItemSearch] = useState("");
  const [itemPage, setItemPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({});
  const type = filters.type || "all";
  const scope = filters.scope || "all";

  /** request name -> { item_row_name: qty to hand over now } */
  const [giveQty, setGiveQty] = useState({});
  const [scans, setScans] = useState({});

  const scanItem = async (request, item, scan) => {
    const requestScans = scans[request.name] || {};
    const previous = requestScans[item.name] || [];
    const allScans = Object.values(requestScans).flat();
    const next = addRequestScan(item, previous, scan, allScans);
    const qty = next.reduce((sum, entry) => sum + Number(entry.qty), 0);
    await post("method/erpnext_ui.item_qr.validate_issue_tracking", { item_code: item.item_code, warehouse: item.warehouse, serial_no: scan.serial_no || "", batch_no: scan.batch_no || "", qty });
    setScans(current => ({ ...current, [request.name]: { ...(current[request.name] || {}), [item.name]: next } }));
    setQty(request.name, item.name, qty);
  };

  const clearScans = (request, item) => {
    setScans(current => ({ ...current, [request.name]: { ...(current[request.name] || {}), [item.name]: [] } }));
    setQty(request.name, item.name, item.outstanding_qty);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setQueueError(null);
    try {
      const message = await getMethod("method/erpnext_ui.api.get_indent_queue");
      setData(message.requests || []);
    } catch (e) {
      setQueueError(e);
      setData([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setHeader({
      actions: [{ label: t("store.mr.allTitle"), variant: "btn-outline-primary", onClick: () => navigate("/store/material-request") }, { label: t("store.directIssue.title"), variant: "btn-primary", onClick: () => navigate("/store/direct-issue") }],
      title: t("store.giveItems.pendingTitle"),
      subtitle: t("store.giveItems.queueHelp"),
      breadcrumbs: [
        { label: t("common.home"), path: "/" },
        { label: t("nav.store"), path: "/store" },
        { label: t("store.giveItems.pendingTitle") },
      ],
    });

    return () => setHeader({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // load only setStates after the awaited API response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);


  const setQty = (requestName, itemName, value) =>
    setGiveQty((p) => ({
      ...p,
      [requestName]: { ...(p[requestName] || {}), [itemName]: value },
    }));

  /** Quantity for a row: what the user typed, else the full outstanding qty. */
  const qtyFor = (request, item) => {
    const typed = giveQty[request.name]?.[item.name];
    return typed === undefined ? item.outstanding_qty : typed;
  };

  /**
   * Prepare a draft Stock Entry against one request for Store to review.
   *
   * `make_stock_entry` is the whitelisted ERPNext mapper. It returns the mapped
   * (still unsaved) Stock Entry with purpose, warehouses, linkage fields and
   * per-line outstanding quantities already filled in, so the only thing this
   * page changes is the quantity the store keeper actually hands over now.
   */
  const give = async (request) => {
    setBusy(true);
    setIssueFailure(null);
    setNotice("");

    try {
      const mapped = await post(
        "method/erpnext.stock.doctype.material_request.material_request.make_stock_entry",
        { source_name: request.name },
      );

      // make_stock_entry returns a mapped-doc list; be tolerant of either shape.
      const doclist = Array.isArray(mapped?.message) ? mapped.message : null;
      const draft = doclist ? doclist[0] : mapped?.message;
      if (!draft) throw new Error(t("common.failedToLoad"));
      if (!draft.posting_date || draft.posting_date === "Today") draft.posting_date = localDateISO();
      if (!draft.posting_time || draft.posting_time === "Now") draft.posting_time = localTimeHHMM();

      // Lower (never raise) each line to what the user typed. Raising above the
      // outstanding quantity would be rejected by ERPNext anyway -- the MR's
      // update_completed_qty check throws on over-issue.
      const wanted = giveQty[request.name] || {};
      const items = (draft.items || []).map((row) => {
        const requestItem = request.items.find((item) => item.name === row.material_request_item);
        const context = {
          project: row.project || requestItem?.project || undefined,
          custom_store_work_order: row.custom_store_work_order || request.custom_store_work_order || request.work_order || undefined,
        };
        const rowScans = scans[request.name]?.[row.material_request_item] || [];
        const tracking = rowScans.length ? {
          use_serial_batch_fields: 1,
          serial_no: rowScans.map(scan => scan.serial_no).filter(Boolean).join("\n"),
          batch_no: rowScans[0].batch_no || "",
        } : requestItem?.qc_serial || requestItem?.qc_batch ? {
          use_serial_batch_fields: 1,
          serial_no: requestItem.qc_serial || "",
          batch_no: requestItem.qc_batch || "",
        } : {};
        const wantedQty = wanted[row.material_request_item];
        if (wantedQty === undefined) return { ...row, ...context, ...tracking };
        const converted = Number(wantedQty) / (Number(row.conversion_factor) || 1);
        // transfer_qty is read-only and re-derived server-side by
        // set_transfer_qty, so posting a value here would be discarded. Strip it
        // rather than sending a stale one.
        const row2 = { ...row };
        delete row2.transfer_qty;
        return { ...row2, ...context, ...tracking, qty: Math.min(Math.max(converted, 0), Number(row.qty) || 0) };
      });

      const keepable = items.filter((row) => Number(row.qty) > 0);
      if (!keepable.length) {
        setNotice(t("store.giveItems.nothingToGive"));
        return;
      }

      const created = await post("resource/Stock Entry", { ...draft, items: keepable });
      const entryName = created?.data?.name;

      if (!entryName) throw new Error(t("common.failedToLoad"));
      navigate(`/store/${encodeURIComponent("Stock Entry")}/${encodeURIComponent(entryName)}?store_review=1`);
    } catch (e) {
      setIssueFailure(e);
    } finally {
      setBusy(false);
    }
  };

  const rows = useMemo(
    () =>
      data.filter((request) => {
        if (type !== "all" && request.material_request_type !== type) return false;
        if (scope === "project" && !request.projects?.length) return false;
        if (scope === "general" && request.projects?.length) return false;
        if (!matchesRequestReferences(request, filters)) return false;
        const text = [request.name, request.display_projects, request.company, request.owner, request.job_card, request.custom_store_job_card, request.work_order, request.custom_store_work_order, request.custom_cutting_plan, ...(request.projects || []), ...request.items.flatMap((item) => [item.item_code, item.item_name, item.warehouse, item.target_warehouse])].filter(Boolean).join(" ").toLowerCase();
        return text.includes(search.trim().toLowerCase());
      }).map((request) => {
        const status = statusOf(request);
        return { ...request, statusLabel: status.label, statusTone: status.tone };
      }),
    [data, search, type, scope, filters],
  );

  const matchingItems = (selectedRequest?.items || []).filter((item) => [item.item_code, item.item_name, item.warehouse, item.target_warehouse, item.qc_serial, item.qc_batch].filter(Boolean).join(" ").toLowerCase().includes(itemSearch.trim().toLowerCase()));
  const itemPageSize = 8;
  const shownItems = matchingItems.slice((itemPage - 1) * itemPageSize, itemPage * itemPageSize);
  const invalidQuantity = (selectedRequest?.items || []).some((item) => {
    const value = qtyFor(selectedRequest, item);
    return value === "" || !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > Number(item.outstanding_qty);
  });
  const missingWarehouse = (selectedRequest?.items || []).some((item) => Number(qtyFor(selectedRequest, item)) > 0 && !item.warehouse);
  const anyQuantity = (selectedRequest?.items || []).some((item) => Number(qtyFor(selectedRequest, item)) > 0);
  const issueError = selectedRequest && issueFailure ? issueErrorDetails(issueFailure, selectedRequest.items) : null;
  const quantityLabel = selectedRequest?.material_request_type === "Material Transfer" ? t("store.giveItems.transferNow") : selectedRequest?.material_request_type === "Customer Provided" ? t("store.giveItems.receiveNow") : t("store.giveItems.issueNow");

  const filterConfig = { filters: [
    { field: "type", label: t("store.giveItems.requestType"), type: "select", options: [
      { value: "Material Issue", label: t("store.entryTypes.materialIssue") },
      { value: "Material Transfer", label: t("store.entryTypes.materialTransfer") },
      { value: "Customer Provided", label: t("store.giveItems.customerProvided") },
    ] },
    { field: "scope", label: t("store.labels.project"), type: "select", options: [
      { value: "project", label: t("store.scopes.project") },
      { value: "general", label: t("store.scopes.general") },
    ] },
    { field: "project", label: t("store.labels.project"), type: "link", doctype: "Project" },
    { field: "work_order", label: t("store.labels.workOrder"), type: "link", doctype: "Work Order" },
  ] };

  return (<>
    <ListLayout loading={loading} error={queueError} onRetry={load} isEmpty={rows.length === 0}
      emptyTitle={search || type !== "all" || scope !== "all" || filters.project || filters.work_order ? t("store.giveItems.noMatches") : t("store.giveItems.empty")}
      actionBar={<ActionBar onSearch={setSearch} resultCount={rows.length} filterConfig={filterConfig} selectedFilters={filters}
        onApplyFilters={setFilters} onClearFilters={() => setFilters({})} onRemoveFilter={(field) => setFilters((previous) => { const next = { ...previous }; delete next[field]; return next; })} />}>
      <div className="divide-y divide-border/60">
        {rows.map((request) => <div key={request.name} className="px-4 py-3">
          <div className="flex flex-wrap items-center gap-3"><button type="button" className="min-w-0 flex-1 text-start" onClick={() => { setSelectedRequest(request); setItemSearch(""); setItemPage(1); }}>
            <span className="block text-sm font-medium text-primary">{request.name}</span>
            <span className="block text-xs text-muted-foreground">{[request.company, request.schedule_date, request.material_request_type, request.job_card || request.custom_store_job_card, request.work_order || request.custom_store_work_order, request.custom_cutting_plan, [!request.projects?.length && t("store.scopes.general"), request.display_projects || request.projects?.join(", ")].filter(Boolean).join(" · ")].filter(Boolean).join(" • ")}</span>
          </button>
          <span className="text-xs text-muted-foreground">{t("store.giveItems.itemCount", { count: request.items.length })}</span>
          <StatusBadge tone={request.statusTone}>{request.statusLabel}</StatusBadge>
          <Button type="button" size="sm" variant="outline" onClick={() => { setSelectedRequest(request); setItemSearch(""); setItemPage(1); }}>{t("store.giveItems.selectItems")}</Button>
          </div>
        </div>)}
      </div>
    </ListLayout>
      <AppModal show={!!selectedRequest} onClose={() => { if (!busy) { setSelectedRequest(null); setIssueFailure(null); setNotice(""); } }} width="xl" title={t("store.giveItems.reviewRequest", { name: selectedRequest?.name || "" })}
        footer={<><Button type="button" variant="outline" disabled={busy} onClick={() => { setSelectedRequest(null); setIssueFailure(null); setNotice(""); }}>{t("common.cancel")}</Button><Button type="button" disabled={busy || invalidQuantity || missingWarehouse || !anyQuantity} onClick={() => give(selectedRequest)}>{t("store.giveItems.reviewEntry")}</Button></>}>
        {selectedRequest && <div className="space-y-3">
          <p className="text-xs text-muted-foreground">{t("store.giveItems.defaultQuantities")}</p>
          <p className="text-xs text-muted-foreground">{t("store.giveItems.stockSnapshotHint")}</p>
          {issueError && <div role="alert" className="border-s-2 border-destructive bg-destructive/5 px-3 py-2 text-sm text-destructive">{issueError.type === "valuation" ? <><p className="font-semibold">{t("store.giveItems.valuationMissing")}{issueError.itemCode ? ` · ${issueError.itemCode}` : ""}</p><p className="mt-1">{t("store.giveItems.valuationHelp")}</p></> : <p className="whitespace-pre-line break-words">{issueError.message}</p>}</div>}
          {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
          <Input value={itemSearch} onChange={(event) => { setItemSearch(event.target.value); setItemPage(1); }} placeholder={t("store.giveItems.filterItems")} aria-label={t("store.giveItems.filterItems")} />
          {invalidQuantity && <p role="alert" className="text-sm text-destructive">{t("store.giveItems.invalidQuantity")}</p>}
          {missingWarehouse && <p role="alert" className="text-sm text-destructive">{t("store.giveItems.noWarehouse")}</p>}
          {!matchingItems.length ? <p className="py-4 text-sm text-muted-foreground">{t("store.giveItems.noMatchingItems")}</p> : <div className="divide-y divide-border/60">{shownItems.map((item) => {
            const rowScans = scans[selectedRequest.name]?.[item.name] || [];
            return <div key={item.name} className="grid gap-3 py-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(7rem,1fr)]">
              <div className="min-w-0"><span className="block text-sm font-medium break-words">{item.item_name}</span><span className="block break-words text-xs text-muted-foreground">{[item.item_code, item.qc_serial || item.qc_batch].filter(Boolean).join(" • ")}</span>{rowScans.length > 0 && <p className="break-words text-xs text-muted-foreground">{rowScans.map(scan => scan.serial_no || scan.batch_no).join(", ")}</p>}</div>
              <div className="break-words text-xs text-muted-foreground">{item.warehouse || t("store.giveItems.noWarehouse")}{item.target_warehouse && <> → {item.target_warehouse}</>}<p>{t("store.giveItems.outstanding")}: {item.outstanding_qty} {item.stock_uom}</p></div>
              <div className="flex min-w-0 flex-wrap items-end gap-2"><label className="min-w-24 flex-1 text-xs text-muted-foreground">{quantityLabel}<span className="flex items-center gap-2"><Input type="number" min="0" max={item.outstanding_qty} step="any" disabled={rowScans.length > 0} aria-label={`${quantityLabel} ${item.item_code}`} value={qtyFor(selectedRequest, item)} onChange={(event) => setQty(selectedRequest.name, item.name, event.target.value)} /><StockAvailability compact item={item} incoming={selectedRequest.material_request_type === "Customer Provided"} /></span></label><ItemQrScanner disabled={busy || !item.warehouse || selectedRequest.material_request_type === "Customer Provided"} onScan={(scan) => scanItem(selectedRequest, item, scan)} />{rowScans.length > 0 && <Button type="button" size="sm" variant="ghost" onClick={() => clearScans(selectedRequest, item)}>{t("qr.clearScans")}</Button>}</div>
            </div>;
          })}</div>}
          {matchingItems.length > itemPageSize && <Pagination currentPage={itemPage} totalPages={Math.ceil(matchingItems.length / itemPageSize)} onPageChange={setItemPage} totalItems={matchingItems.length} pageSize={itemPageSize} />}
        </div>}
      </AppModal>
    </>
  );
}
