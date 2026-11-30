import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { TriangleAlert } from "lucide-react";
import { get } from "../../../../services/api";
import { useToast } from "../../../../context/ToastContext";
import AppModal from "../../../../components/AppModal";
import { StatusBadge } from "../../../../components/List/StatusBadge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { saveDocument, submitDocument, getWorkflowActions, hasConfiguredWorkflow, workflowActionLabelKey } from "../../../../lib/docTransition";
import { JOB_CARD_STATUS_UI, WORK_ORDER_STATUS_UI, workOrderActionsFor } from "../../actions";
import JobCardPreviewModal from "../../job-cards/JobCardPreviewModal";
import {
  reopenWorkOrder,
  stopWorkOrder,
} from "../../jobActions";

/** Chrome per action; the label comes from i18n at render time. */
const ACTION_STYLE = {
  startNext: "bg-primary text-primary-foreground hover:bg-primary/90",
  stop: "border-amber-500/40 bg-amber-500/10 text-amber-600 hover:bg-amber-500/20",
  reopen:
    "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20",
};

const ACTION_LABEL_KEY = {
  startNext: "production.startWorkOrder",
  stop: "production.stopOrder",
  reopen: "production.reopenOrder",
};

/** Review a work order, its job cards and material transfer. */
export default function WorkOrderPreviewModal({
  show,
  onClose,
  doc,
  onSuccess,
  startInTransfer = false,
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const [fullDoc, setFullDoc] = useState(null);
  const [busy, setBusy] = useState(null);
  const [transferQty, setTransferQty] = useState(null);
  const [stockCheck, setStockCheck] = useState(null);
  const [materialTab, setMaterialTab] = useState("available");
  const [transferDoc, setTransferDoc] = useState(null);
  const [transferSaved, setTransferSaved] = useState(false);
  const [transferDirty, setTransferDirty] = useState(false);
  const [workflow, setWorkflow] = useState({ hasWorkflow: false, actions: [] });
  const [tracking, setTracking] = useState({});
  const [transferError, setTransferError] = useState("");
  const [cards, setCards] = useState([]);
  const [cardsError, setCardsError] = useState("");
  const [selectedCard, setSelectedCard] = useState(null);

  const loadDoc = async () => {
    const res = await get(`resource/Work Order/${encodeURIComponent(doc.name)}`);
    setFullDoc(res.data);
    try {
      const allCards = [];
      const pageSize = 100;
      let page;
      do {
        const result = await get("resource/Job Card", {
          fields: JSON.stringify(["name", "operation", "workstation", "status", "for_quantity", "total_completed_qty"]),
          filters: JSON.stringify([["work_order", "=", doc.name], ["docstatus", "!=", 2]]),
          order_by: "sequence_id asc, creation asc",
          limit_start: allCards.length,
          limit_page_length: pageSize,
        });
        page = result.data || [];
        allCards.push(...page);
      } while (page.length === pageSize);
      setCards(allCards);
      setCardsError("");
    } catch (error) {
      setCards([]);
      setCardsError(error.message || t("production.loadFailed"));
    }
    return res.data;
  };

  useEffect(() => {
    if (show && doc) {
      // Reset the previous order's transfer before loading the selected order.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTransferQty(null);
      setTransferDoc(null);
      setTransferSaved(false);
      setTransferDirty(false);
      setStockCheck(null);
      setTransferError("");
      loadDoc().then(async (order) => {
        if (!startInTransfer) return;
        const qty = String(Math.max(0, Number(order.qty || 0) - Number(order.material_transferred_for_manufacturing || 0)));
        setTransferQty(qty);
        setBusy("startNext");
        try {
          const result = await get("method/erpnext_ui.api.get_project_material_transfer_shortages", { work_order: order.name, qty });
          setStockCheck({ qty, ...result.message });
        } catch (error) { setTransferError(error?.message || t("production.actionFailed")); }
        finally { setBusy(null); }
      }).catch((error) => toast.error(error?.message || t("production.loadFailed")));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, doc]);

  const runAction = async (key) => {
    setBusy(key);
    try {
      if (key === "startNext") {
        const qty = String(Math.max(0, Number(fullDoc.qty || 0) - Number(fullDoc.material_transferred_for_manufacturing || 0)));
        setTransferQty(qty);
        const result = await get("method/erpnext_ui.api.get_project_material_transfer_shortages", { work_order: doc.name, qty });
        setStockCheck({ qty, ...result.message });
        return;
      } else if (key === "stop") {
        await stopWorkOrder(doc.name);
        toast.success(t("production.woStoppedToast"));
      } else {
        await reopenWorkOrder(doc.name);
        toast.success(t("production.woReopenedToast"));
      }

      // Status is what changed, so the preview must show it before the
      // operator decides again.
      await loadDoc();
      onSuccess && onSuccess();
    } catch (e) {
      // The server's own sentence ("Transaction not allowed against stopped
      // Work Order") is the only explanation worth showing.
      console.error(e);
      toast.error(e?.message || t("production.actionFailed"));
    } finally {
      setBusy(null);
    }
  };

  if (!fullDoc) return null;

  if (selectedCard) return <JobCardPreviewModal show doc={selectedCard} onClose={() => { setSelectedCard(null); loadDoc(); }} onSuccess={loadDoc} />;

  const statusUi = WORK_ORDER_STATUS_UI[fullDoc.status] || {
    labelKey: "production.statusUnknown",
    tone: "open",
  };

  const actions = workOrderActionsFor(fullDoc.status).filter((key) => key !== "startNext" || (Number(fullDoc.docstatus) === 1 && !Number(fullDoc.skip_transfer) && fullDoc.transfer_material_against !== "Job Card" && (fullDoc.required_items || []).some((row) => Number(row.transferred_qty || 0) < Number(row.required_qty || 0))));
  const materials = stockCheck?.qty === transferQty ? stockCheck.materials || [] : [];
  const availableMaterials = materials.filter((row) => Number(row.available) > 0);
  const unavailableMaterials = materials.filter((row) => (stockCheck.shortages || []).some((shortage) => shortage.item === row.item && shortage.warehouse === row.warehouse && shortage.uom === row.uom));
  const prepareTransfer = async () => {
    setBusy("transfer");
    setTransferError("");
    try {
      if (!stockCheck || stockCheck.qty !== transferQty) {
        const check = await get("method/erpnext_ui.api.get_project_material_transfer_shortages", { work_order: doc.name, qty: transferQty });
        setStockCheck({ qty: transferQty, ...check.message });
        if (check.message.shortages?.length) return;
      }
      const result = await get("method/erpnext_ui.api.get_project_material_transfer", { work_order: doc.name, qty: transferQty });
      const draft = result.message.existing_name ? (await get(`resource/Stock%20Entry/${encodeURIComponent(result.message.existing_name)}`)).data : result.message;
      const codes = [...new Set((draft.items || []).map((row) => row.item_code).filter(Boolean))];
      const details = await Promise.all(codes.map(async (code) => [code, (await get(`resource/Item/${encodeURIComponent(code)}`)).data]));
      setTracking(Object.fromEntries(details));
      setTransferDoc(draft);
      setTransferSaved(!!result.message.existing_name);
      setTransferDirty(false);
      if (result.message.existing_name) await loadTransferWorkflow(draft);
    } catch (error) { setTransferError(error?.message || t("production.actionFailed")); }
    finally { setBusy(null); }
  };
  const loadTransferWorkflow = async (draft) => {
    const [configured, transitions] = await Promise.all([hasConfiguredWorkflow("Stock Entry"), getWorkflowActions({ doctype: "Stock Entry", doc: draft })]);
    setWorkflow({ hasWorkflow: configured !== false, actions: transitions.actions });
  };
  const refreshTransfer = async (name) => {
    const draft = (await get(`resource/Stock%20Entry/${encodeURIComponent(name)}`)).data;
    setTransferDoc(draft);
    setTransferSaved(true);
    setTransferDirty(false);
    if (Number(draft.docstatus) === 0) await loadTransferWorkflow(draft);
    else setWorkflow({ hasWorkflow: false, actions: [] });
    await loadDoc();
  };
  const saveTransfer = async () => {
    setBusy("save"); setTransferError("");
    try {
      const result = await saveDocument({ doctype: "Stock Entry", name: transferSaved ? transferDoc.name : undefined, doc: transferDoc });
      await refreshTransfer(result.data.name);
    } catch (error) {
      if (error.savedDocName) await refreshTransfer(error.savedDocName);
      setTransferError(error?.message || t("production.actionFailed"));
    } finally { setBusy(null); }
  };
  const submitTransfer = async (action) => {
    setBusy("submit"); setTransferError("");
    try { await submitDocument({ doctype: "Stock Entry", name: transferDoc.name, action }); await refreshTransfer(transferDoc.name); }
    catch (error) { setTransferError(error?.message || t("production.actionFailed")); }
    finally { setBusy(null); }
  };

  return (
    <AppModal
      show={show}
      onClose={onClose}
      title={t("production.workOrderTitle", { name: doc.name })}
      width="full"
      contentClassName="h-[92vh]"
      bodyClassName="p-0 md:overflow-hidden"
      footer={
        <div className="flex w-full gap-2">
          {transferQty !== null ? <><Button variant="outline" onClick={() => { setTransferQty(null); setStockCheck(null); setTransferDoc(null); setTransferError(""); }} disabled={busy !== null}>{t("common.back")}</Button>{materialTab === "available" && (!transferDoc ? <Button onClick={prepareTransfer} disabled={busy !== null || !(Number(transferQty) > 0) || (stockCheck?.qty === transferQty && materials.length > 0 && availableMaterials.length === 0)}>{t(stockCheck?.qty === transferQty && stockCheck.shortages?.length ? "production.continueDespiteShortage" : "production.reviewTransfer")}</Button> : Number(transferDoc.docstatus) === 0 || !transferSaved ? <><Button onClick={saveTransfer} disabled={busy !== null || (transferSaved && !transferDirty)}>{t("common.save")}</Button>{transferSaved && !transferDirty && (workflow.hasWorkflow ? workflow.actions.map((action) => <Button key={action.action} onClick={() => submitTransfer(action.action)} disabled={busy !== null}>{t(workflowActionLabelKey(action.action) || action.action)}</Button>) : <Button onClick={() => submitTransfer()} disabled={busy !== null}>{t("common.submit")}</Button>)}</> : null)}</> : actions.map((key) => (
            <Button
              key={key}
              variant={key === "startNext" ? "default" : "outline"}
              className={`flex-1 ${ACTION_STYLE[key]}`}
              disabled={busy !== null}
              onClick={() => runAction(key)}
            >
              {busy === key ? t("production.processing") : t(ACTION_LABEL_KEY[key])}
            </Button>
          ))}
        </div>
      }
    >
      <div className="grid min-h-full md:h-full md:min-h-0 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="min-w-0 space-y-2 border-b border-border p-3 md:overflow-y-auto md:border-b-0 md:border-e">
      <div className="font-semibold">{fullDoc.production_item}</div>

      <div className="text-xs text-muted-foreground">
        {t("production.woQty", {
          produced: fullDoc.produced_qty || 0,
          total: fullDoc.qty || 0,
        })}
      </div>

      <div>
        <StatusBadge tone={statusUi.tone}>{t(statusUi.labelKey)}</StatusBadge>
      </div>

      <section>
        <div className="mb-2 font-semibold">{t("production.jobCards")} <span className="text-xs font-normal text-muted-foreground">({cards.length})</span></div>
        {cardsError ? <p role="alert" className="text-sm text-destructive">{cardsError}</p> : cards.length ? <div className="overflow-x-auto rounded-md border border-border"><table className="w-full text-start text-sm"><thead className="bg-muted/50 text-xs text-muted-foreground"><tr><th className="px-2 py-1.5 text-start">{t("production.operations")}</th><th className="px-2 py-1.5 text-start">{t("common.name")}</th><th className="px-2 py-1.5 text-start">{t("common.status")}</th><th className="px-2 py-1.5 text-end">{t("production.jobProgress")}</th></tr></thead><tbody>{cards.map((card) => {
          const ui = JOB_CARD_STATUS_UI[card.status] || { labelKey: "production.statusUnknown", tone: "open" };
          return <tr key={card.name} className="border-t border-border"><td className="p-2"><button type="button" className="text-start font-medium text-primary hover:underline" onClick={() => setSelectedCard(card)}>{card.operation || card.name}</button><span className="block text-xs text-muted-foreground">{card.workstation || "—"}</span></td><td className="p-2"><button type="button" className="text-start text-primary hover:underline" onClick={() => setSelectedCard(card)}>{card.name}</button></td><td className="p-2"><StatusBadge tone={ui.tone}>{t(ui.labelKey)}</StatusBadge></td><td className="p-2 text-end tabular-nums">{card.total_completed_qty || 0} / {card.for_quantity || 0}</td></tr>;
        })}</tbody></table></div> : <p className="text-sm text-muted-foreground">{Number(fullDoc.docstatus) === 0 ? t("production.jobCardsAfterSubmit") : t("production.noWorkOrderJobCards")}</p>}
      </section>
        </div>
        <div className="min-w-0 space-y-2 p-3 md:overflow-y-auto">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-border pb-2 text-xs">
            <h2 className="text-sm font-semibold">{t("production.transferReview")}</h2>
            <span><span className="text-muted-foreground">{t("production.sourceWarehouse")}:</span> {fullDoc.source_warehouse || "—"}</span>
            <span><span className="text-muted-foreground">{t("production.wipWarehouse")}:</span> {fullDoc.wip_warehouse || "—"}</span>
          </div>
          {transferQty === null && <p className="text-sm text-muted-foreground">{t("production.transferReviewHelp")}</p>}
      {transferQty !== null && <label className="flex max-w-sm items-center gap-3 text-sm font-medium">{t("production.transferQuantity")}<Input className="h-8 w-28" type="number" min="0" step="any" disabled={!!transferDoc} value={transferQty} onChange={(event) => setTransferQty(event.target.value)} /></label>}
      {transferError && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{transferError}</p>}
      {transferQty !== null && stockCheck?.qty === transferQty && <Tabs value={materialTab} onValueChange={setMaterialTab} className="space-y-3">
        <TabsList className="w-full"><TabsTrigger className="flex-1" value="available">{t("production.materialsAvailableTab")} ({availableMaterials.length})</TabsTrigger><TabsTrigger className="flex-1" value="unavailable">{t("production.materialsUnavailableTab")} ({unavailableMaterials.length})</TabsTrigger></TabsList>
        <TabsContent value="available" className="space-y-3">
      {transferDoc && <div className="rounded-md border border-border p-3 text-sm"><p className="font-medium">{transferSaved ? transferDoc.name : t("production.transferUnsaved")}</p><p className="text-xs text-muted-foreground">{Number(transferDoc.docstatus) === 1 ? t("production.transferSubmitted") : transferSaved ? t("production.transferDraft") : t("production.transferReviewBeforeSave")}</p></div>}
      {transferDoc && (transferDoc.items || []).map((row, index) => {
        const item = tracking[row.item_code];
        if (!Number(item?.has_batch_no) && !Number(item?.has_serial_no)) return null;
        const disabled = Number(transferDoc.docstatus) !== 0 || !!row.serial_and_batch_bundle;
        const update = (field, value) => { setTransferDoc((current) => ({ ...current, items: current.items.map((entry, i) => i === index ? { ...entry, use_serial_batch_fields: 1, [field]: value } : entry) })); setTransferDirty(true); };
        return <div key={row.name || index} className="space-y-2 rounded-md border border-border p-3 text-sm"><p className="font-medium">{row.item_code}</p>{row.serial_and_batch_bundle ? <p className="text-xs text-muted-foreground">{t("production.trackingBundle", { name: row.serial_and_batch_bundle })}</p> : <><p className="text-xs text-muted-foreground">{t("production.trackingHelp")}</p>{!!Number(item.has_batch_no) && <label className="block text-xs">{t("production.transferBatch")}<Input className="mt-1" value={row.batch_no || ""} disabled={disabled} onChange={(event) => update("batch_no", event.target.value)} /></label>}{!!Number(item.has_serial_no) && <label className="block text-xs">{t("production.transferSerials")}<textarea className="mt-1 min-h-20 w-full rounded-md border border-input bg-background p-2" value={row.serial_no || ""} disabled={disabled} onChange={(event) => update("serial_no", event.target.value)} /></label>}</>}</div>;
      })}
        </TabsContent>
        <TabsContent value="unavailable"><p className="text-xs text-muted-foreground">{t(stockCheck.existing_draft ? "production.shortageExistingDraft" : "production.shortageHelp")}</p></TabsContent>
      </Tabs>}
      {transferQty !== null && stockCheck?.qty === transferQty && <div className="space-y-2">
        <p className="text-xs text-muted-foreground">{t("production.partialMaterialTabsHelp")}</p>
        {(materialTab === "available" ? availableMaterials : unavailableMaterials).length === 0 ? <p className="rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">{t(materialTab === "available" ? "production.noAvailableMaterials" : "production.noUnavailableMaterials")}</p> : <div className="max-h-[min(55vh,38rem)] overflow-auto rounded-md border border-border"><table className="w-full min-w-[400px] text-xs"><thead className="sticky top-0 bg-muted text-xs text-muted-foreground"><tr><th className="px-2 py-1.5 text-start">{t("production.materialAndWarehouse")}</th><th className="px-2 py-1.5 text-end">{t("production.stockRequired")}</th><th className="px-2 py-1.5 text-end">{t("production.stockAvailable")}</th><th className="px-2 py-1.5 text-end">{t("production.stockMissing")}</th></tr></thead><tbody>{(materialTab === "available" ? availableMaterials : unavailableMaterials).map((row) => {
          const missing = stockCheck.shortages.some((shortage) => shortage.item === row.item && shortage.warehouse === row.warehouse && shortage.uom === row.uom);
          return <tr key={`${row.item}-${row.warehouse}-${row.uom}`} className={`border-t border-border ${missing ? "bg-amber-500/10" : ""}`}><td className="px-2 py-1"><div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0"><span className="break-words font-medium">{row.item}</span><span className="text-muted-foreground">· {row.warehouse}</span>{missing && <span className="inline-flex items-center text-amber-700 dark:text-amber-400" title={t("production.stockMissing")}><TriangleAlert className="size-3.5" aria-hidden="true" /><span className="sr-only">{t("production.stockMissing")}</span></span>}</div></td><td className="whitespace-nowrap px-2 py-1 text-end tabular-nums">{row.required} {row.uom}</td><td className="whitespace-nowrap px-2 py-1 text-end tabular-nums">{row.available} {row.uom}</td><td className={`whitespace-nowrap px-2 py-1 text-end font-medium tabular-nums ${missing ? "text-amber-700 dark:text-amber-400" : ""}`}>{missing ? `${row.shortage} ${row.uom}` : "—"}</td></tr>;
        })}</tbody></table></div>}</div>}
        </div>
      </div>
    </AppModal>
  );
}
