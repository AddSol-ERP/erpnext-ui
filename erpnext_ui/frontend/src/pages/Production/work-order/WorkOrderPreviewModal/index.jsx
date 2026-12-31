import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { TriangleAlert } from "lucide-react";
import { get, post } from "../../../../services/api";
import { useToast } from "../../../../context/ToastContext";
import AppModal from "../../../../components/AppModal";
import { StatusBadge } from "../../../../components/List/StatusBadge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { plainText } from "../../../../lib/displayText";
import { saveDocument, submitDocument, getWorkflowActions, hasConfiguredWorkflow, workflowActionLabelKey } from "../../../../lib/docTransition";
import { JOB_CARD_STATUS_UI, WORK_ORDER_STATUS_UI } from "../../actions";
import { reviewWorkOrderActions } from "../reviewActions";
import JobCardPreviewModal from "../../job-cards/JobCardPreviewModal";
import JobCardProgressDialog from "../../job-cards/JobCardProgressDialog";
import OperationsPreview from "./OperationsPreview";
import TrackingPicker from "./TrackingPicker";
import TransferHistory from "./TransferHistory";
import PlannedResources from "../../projects/PlannedResources.jsx";
import usePlannedResources from "../../projects/usePlannedResources";
import {
  reopenWorkOrder,
  startNextJobCard,
  stopWorkOrder,
} from "../../jobActions";

/** Chrome per action; the label comes from i18n at render time. */
const ACTION_STYLE = {
  startNext: "bg-primary text-primary-foreground hover:bg-primary/90",
  stop: "border-warning/40 bg-warning/10 text-warning hover:bg-warning/20",
  reopen:
    "border-success/40 bg-success/10 text-success hover:bg-success/20",
};

const ACTION_LABEL_KEY = {
  startNext: "production.startWorkOrder",
  stop: "production.stopOrder",
  reopen: "production.reopenOrder",
};

function ReviewSurface({ pageMode, onClose, title, children, footer, ...modalProps }) {
  if (!pageMode) return <AppModal {...modalProps} onClose={onClose} title={title} footer={footer}>{children}</AppModal>;
  return <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-none border border-border bg-card"><div className="min-h-0 flex-1 overflow-y-auto md:overflow-hidden">{children}</div><footer className="border-t border-border p-3">{footer}</footer></div>;
}

/** Review a work order, its job cards and material transfer. */
export default function WorkOrderPreviewModal({
  show,
  onClose,
  doc,
  onSuccess,
  startInTransfer = false,
  pageMode = false,
  projectContext,
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const [fullDoc, setFullDoc] = useState(null);
  const plannedResources = usePlannedResources(show && fullDoc?.name === doc?.name ? fullDoc : null);
  const [showPlannedResources, setShowPlannedResources] = useState(false);
  const [referenceDetails, setReferenceDetails] = useState({});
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
  const [bundleEntries, setBundleEntries] = useState({});
  const [bundleErrors, setBundleErrors] = useState([]);
  const [cards, setCards] = useState([]);
  const [operationProgress, setOperationProgress] = useState(null);
  const [operationProgressError, setOperationProgressError] = useState("");
  const [cardsError, setCardsError] = useState("");
  const [cardsLoaded, setCardsLoaded] = useState(false);
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [selectedCard, setSelectedCard] = useState(null);
  const [showOperations, setShowOperations] = useState(false);
  const [showJobProgress, setShowJobProgress] = useState(false);
  const [transferRevision, setTransferRevision] = useState(0);
  const [transferRequirement, setTransferRequirement] = useState({ order: "", required: null, error: "" });
  const [finishQty, setFinishQty] = useState(null);
  const [finishError, setFinishError] = useState("");

  const projectId = show ? fullDoc?.project : "";
  const itemId = show ? fullDoc?.production_item : "";
  useEffect(() => {
    let active = true;
    const fetchReference = (doctype, name) => name
      ? get(`resource/${doctype}/${encodeURIComponent(name)}`).then((response) => response.data).catch(() => null)
      : Promise.resolve(null);
    Promise.all([fetchReference("Project", projectId), fetchReference("Item", itemId)]).then(([project, item]) => {
      if (active) setReferenceDetails({ projectId, itemId, project, item });
    });
    return () => { active = false; };
  }, [projectId, itemId]);

  const loadDoc = async () => {
    const res = await get(`resource/Work Order/${encodeURIComponent(doc.name)}`);
    setFullDoc(res.data);
    setOperationProgress(null);
    setOperationProgressError("");
    try {
      const response = await get("method/erpnext_ui.project_health.get_work_order_operation_progress", { work_order: doc.name });
      setOperationProgress(response.message || null);
    } catch (error) {
      setOperationProgress(null);
      setOperationProgressError(error.message || t("production.operationProgressUnavailable"));
    }
    setCardsLoaded(false);
    let loadedCards = null;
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
      loadedCards = allCards;
      setCardsError("");
    } catch (error) {
      setCards([]);
      setCardsError(error.message || t("production.loadFailed"));
    } finally {
      setCardsLoaded(true);
    }
    return { order: res.data, cards: loadedCards };
  };

  useEffect(() => {
    if (show && doc) {
      // Reset the previous order's transfer before loading the selected order.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTransferQty(null);
      setFinishQty(null);
      setFinishError("");
      setShowOperations(false);
      setConfirmRelease(false);
      setCardsLoaded(false);
      setTransferDoc(null);
      setTransferSaved(false);
      setTransferDirty(false);
      setStockCheck(null);
      setTransferError("");
      setBundleEntries({});
      setBundleErrors([]);
      loadDoc().then(async ({ order, cards: loadedCards }) => {
        try {
          const response = await get("method/erpnext_ui.api.get_work_order_transfer_requirement", { work_order: order.name });
          setTransferRequirement({ order: order.name, required: response.message.required, error: "" });
          if (!startInTransfer || !response.message.required || !loadedCards?.length || !["Not Started", "In Process"].includes(order.status) || !(order.required_items || []).some((row) => Number(row.transferred_qty || 0) < Number(row.required_qty || 0))) return;
        } catch (error) {
          setTransferRequirement({ order: order.name, required: null, error: error.message || t("production.actionFailed") });
          return;
        }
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
        if (transferRequirement.order !== doc.name || transferRequirement.required == null) throw new Error(transferRequirement.error || t("production.loadFailed"));
        const needsTransfer = transferRequirement.required && !Number(fullDoc.skip_transfer) && fullDoc.transfer_material_against !== "Job Card" && (fullDoc.required_items || []).some((row) => Number(row.transferred_qty || 0) < Number(row.required_qty || 0));
        if (!needsTransfer) {
          const started = await startNextJobCard(doc.name);
          if (!started) throw new Error(t("production.nothingToStart"));
          toast.success(t("production.jobStartedToast"));
          await loadDoc();
          onSuccess?.();
          return;
        }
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

  if (projectContext && fullDoc.project !== projectContext) return <div className="space-y-2 p-4"><p role="alert" className="text-sm text-destructive">{t("production.workOrderProjectMismatch")}</p><Button size="sm" variant="outline" onClick={onClose}>{t("common.back")}</Button></div>;

  if (showJobProgress && fullDoc) return <JobCardProgressDialog order={fullDoc} onClose={() => setShowJobProgress(false)} onJob={(card) => { setShowJobProgress(false); setSelectedCard(card); }} />;
  if (selectedCard) return <JobCardPreviewModal show doc={selectedCard} onClose={() => { setSelectedCard(null); loadDoc(); }} onSuccess={loadDoc} />;

  const canRelease = Number(fullDoc.docstatus) === 1 && !["Stopped", "Closed", "Completed", "Cancelled"].includes(fullDoc.status) && !!fullDoc.operations?.length && cardsLoaded && !cardsError && !cards.length;
  const releaseOrder = async () => {
    setBusy("release");
    try {
      await post("method/erpnext_ui.work_order_scheduling.release_work_order", { name: fullDoc.name });
      setConfirmRelease(false);
      await loadDoc();
      toast.success(t("production.workOrderReleased"));
      onSuccess?.();
    } catch (error) { toast.error(error.message || t("production.actionFailed")); }
    finally { setBusy(null); }
  };

  const statusUi = WORK_ORDER_STATUS_UI[fullDoc.status] || {
    labelKey: "production.statusUnknown",
    tone: "open",
  };
  const projectDetails = referenceDetails.projectId === projectId ? referenceDetails.project : null;
  const itemDetails = referenceDetails.itemId === itemId ? referenceDetails.item : null;
  const itemName = fullDoc.item_name || itemDetails?.item_name || "";
  const itemDescription = plainText(fullDoc.description || itemDetails?.description);
  const projectDescription = plainText(projectDetails?.notes);

  const actions = reviewWorkOrderActions(fullDoc, cards, cardsLoaded, cardsError);
  const canFinish = Number(fullDoc.docstatus) === 1 && ["Not Started", "In Process"].includes(fullDoc.status) && Number(fullDoc.qty || 0) > Number(fullDoc.produced_qty || 0);
  const finishOrder = async () => {
    setBusy("finish");
    setFinishError("");
    try {
      const result = await post("method/erpnext_ui.api.prepare_work_order_manufacture", { work_order: fullDoc.name, qty: finishQty });
      if (result.message.needs_material) {
        toast.info(result.message.materials_prefilled ? t("production.finishReviewMaterials", { defaultValue: "Review the transferred materials and quantities consumed before saving." }) : t("production.finishNeedsMaterial", { defaultValue: "Add the actual raw materials consumed before saving the Manufacture entry." }));
        navigate("/projects/Stock%20Entry/new?store_review=1", { state: { manufacturingTransfer: result.message.draft } });
        return;
      }
      if (result.message.existing) toast.info(t("production.finishExistingDraft", { defaultValue: "An existing Manufacture draft was opened. Check its quantity before submitting." }));
      navigate(`/projects/Stock%20Entry/${encodeURIComponent(result.message.name)}?store_review=1`);
    } catch (error) { setFinishError(error?.message || t("production.actionFailed")); }
    finally { setBusy(null); }
  };
  const canTransfer = transferRequirement.order === fullDoc.name && transferRequirement.required === true && cardsLoaded && !cardsError && cards.length > 0 && ["Not Started", "In Process"].includes(fullDoc.status) && !Number(fullDoc.skip_transfer) && fullDoc.transfer_material_against !== "Job Card" && (fullDoc.required_items || []).some((row) => Number(row.transferred_qty || 0) < Number(row.required_qty || 0));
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
    if (Number(draft.docstatus) === 1) {
      const names = [...new Set((draft.items || []).map((row) => row.serial_and_batch_bundle).filter(Boolean))];
      const bundles = await Promise.all(names.map(async (bundle) => {
        try { return { name: bundle, entries: (await get(`resource/Serial%20and%20Batch%20Bundle/${encodeURIComponent(bundle)}`)).data.entries || [] }; }
        catch { return { name: bundle, error: true }; }
      }));
      setBundleEntries(Object.fromEntries(bundles.filter((bundle) => !bundle.error).map((bundle) => [bundle.name, bundle.entries])));
      setBundleErrors(bundles.filter((bundle) => bundle.error).map((bundle) => bundle.name));
    }
    await loadDoc();
    setTransferRevision((value) => value + 1);
  };
  const saveTransfer = async () => {
    setBusy("save"); setTransferError("");
    try {
      const used = new Set();
      for (const row of transferDoc.items || []) {
        const serials = (row.serial_no || "").split("\n").map((value) => value.trim()).filter(Boolean);
        const required = Number(row.transfer_qty || Number(row.qty || 0) * Number(row.conversion_factor || 1));
        if (serials.length > required) throw new Error(`${row.item_code}: ${t("production.trackingLimit")}`);
        for (const serial of serials) {
          if (used.has(serial)) throw new Error(`${serial}: ${t("production.duplicateSerial")}`);
          used.add(serial);
        }
      }
      const result = await saveDocument({ doctype: "Stock Entry", name: transferSaved ? transferDoc.name : undefined, doc: transferDoc });
      setTransferDoc(result.data);
      setTransferSaved(true);
      setTransferDirty(false);
      toast.success(t("production.transferSavedToast", { name: result.data.name }));
      await refreshTransfer(result.data.name);
    } catch (error) {
      if (error.savedDocName) await refreshTransfer(error.savedDocName);
      setTransferError(error?.message || t("production.actionFailed"));
    } finally { setBusy(null); }
  };
  const submitTransfer = async (action) => {
    setBusy("submit"); setTransferError("");
    try { await submitDocument({ doctype: "Stock Entry", name: transferDoc.name, action }); toast.success(t("production.transferActionSaved")); await refreshTransfer(transferDoc.name); }
    catch (error) { setTransferError(error?.message || t("production.actionFailed")); }
    finally { setBusy(null); }
  };

  return (
    <ReviewSurface
      pageMode={pageMode}
      show={show}
      onClose={onClose}
      title={t("production.workOrderTitle", { name: doc.name })}
      width="full"
      contentClassName="h-[92vh]"
      bodyClassName="px-0 py-5 md:overflow-hidden"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          {finishQty !== null ? <div className="flex flex-wrap items-center justify-end gap-2"><label htmlFor="finish-work-order-qty" className="text-sm">{t("production.finishQuantity", { defaultValue: "Quantity to manufacture" })}</label><Input id="finish-work-order-qty" className="w-28" type="number" min="0" step="any" value={finishQty} onChange={(event) => setFinishQty(event.target.value)} /><Button variant="outline" disabled={busy !== null} onClick={() => { setFinishQty(null); setFinishError(""); }}>{t("common.cancel")}</Button><Button disabled={busy !== null || !(Number(finishQty) > 0)} onClick={finishOrder}>{t("production.reviewFinishedGoods", { defaultValue: "Review finished goods" })}</Button>{finishError && <p role="alert" className="w-full text-sm text-destructive">{finishError}</p>}</div> : canFinish && transferQty === null && <Button variant="outline" disabled={busy !== null} onClick={() => setFinishQty(String(Math.max(0, Number(fullDoc.qty) - Number(fullDoc.produced_qty || 0))))}>{t("production.finishWorkOrder", { defaultValue: "Finish Work Order" })}</Button>}
          {finishQty !== null ? null : transferQty !== null ? <><div className="ms-auto flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" disabled={busy !== null} onClick={() => { setTransferQty(null); setStockCheck(null); setTransferDoc(null); setTransferError(""); }}>{t("common.cancel")}</Button>{materialTab === "available" && (!transferDoc ? <Button onClick={prepareTransfer} disabled={busy !== null || !(Number(transferQty) > 0) || (stockCheck?.qty === transferQty && materials.length > 0 && availableMaterials.length === 0)}>{t(stockCheck?.qty === transferQty && stockCheck.shortages?.length ? "production.continueDespiteShortage" : "production.reviewTransfer")}</Button> : Number(transferDoc.docstatus) === 0 || !transferSaved ? <><Button onClick={saveTransfer} disabled={busy !== null || (transferSaved && !transferDirty)}>{t("common.save")}</Button>{transferSaved && !transferDirty && (workflow.hasWorkflow ? workflow.actions.map((action) => <Button key={action.action} onClick={() => submitTransfer(action.action)} disabled={busy !== null}>{t(workflowActionLabelKey(action.action) || action.action)}</Button>) : <Button onClick={() => submitTransfer()} disabled={busy !== null}>{t("common.submit")}</Button>)}</> : null)}</div></> : actions.includes("release") ? (confirmRelease ? <div className="ms-auto flex flex-wrap items-center justify-end gap-2"><span className="text-sm text-muted-foreground">{t("production.confirmReleaseWorkOrder")}</span><Button type="button" variant="outline" disabled={busy !== null} onClick={() => setConfirmRelease(false)}>{t("common.cancel")}</Button><Button type="button" disabled={busy !== null} onClick={releaseOrder}>{t("production.confirmRelease")}</Button></div> : <Button type="button" className="ms-auto" disabled={busy !== null} onClick={() => setConfirmRelease(true)}>{t("production.releaseWorkOrder")}</Button>) : actions.map((key) => (
            <Button
              key={key}
              variant={key === "startNext" ? "default" : "outline"}
              className={ACTION_STYLE[key]}
              disabled={busy !== null || (key === "startNext" && (transferRequirement.order !== fullDoc.name || transferRequirement.required == null))}
              onClick={() => runAction(key)}
            >
              {busy === key ? t("production.processing") : t(ACTION_LABEL_KEY[key])}
            </Button>
          ))}
        </div>
      }
    >
      <div className="grid min-h-full md:h-full md:min-h-0 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 space-y-2 border-b border-border p-3 md:overflow-y-auto md:border-b-0 md:border-e">
      <div className="space-y-2 border-b border-border pb-2 text-sm">
        <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        {fullDoc.project && <span className="min-w-0 flex-1 basis-36 break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">{projectDetails?.project_name && projectDetails.project_name !== fullDoc.project ? `${projectDetails.project_name} · ${fullDoc.project}` : fullDoc.project}{projectDescription && projectDescription !== projectDetails?.project_name && ` · ${projectDescription}`}</span>}
        <div className="ms-auto flex flex-wrap items-center justify-end gap-x-2 gap-y-1"><span className="text-xs text-muted-foreground">{t("production.woQty", { produced: fullDoc.produced_qty || 0, total: fullDoc.qty || 0 })}</span><StatusBadge tone={statusUi.tone}>{t(statusUi.labelKey)}</StatusBadge></div>
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="min-w-0 flex-1 basis-40 break-words font-semibold [overflow-wrap:anywhere]">{itemName || fullDoc.production_item}{itemName && itemName !== fullDoc.production_item && <span className="text-xs font-normal text-muted-foreground"> · {fullDoc.production_item}</span>}</p>
            {!!fullDoc.operations?.length && fullDoc.name === doc?.name && (
              <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={() => setShowOperations(true)}>
                {t("manufacturing.viewOperations")} ({fullDoc.operations.length})
              </Button>
            )}
          </div>
          {itemDescription && itemDescription !== itemName && itemDescription !== fullDoc.production_item && <p className="break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">{itemDescription}</p>}
        </div>
      </div>

      {showOperations && fullDoc.name === doc?.name && !!fullDoc.operations?.length &&
        <OperationsPreview order={fullDoc} resources={plannedResources.resources} onClose={() => setShowOperations(false)} />}
      <section>
        {plannedResources.error && <p role="alert" className="mb-2 text-xs text-muted-foreground">{t("operationPlanning.plannedResourcesUnavailable", { defaultValue: "The selected operation plan's resources could not be loaded." })}</p>}
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">{t("production.jobCards")} <span className="text-xs font-normal text-muted-foreground">({cards.length})</span></span><div className="flex flex-wrap gap-2">{plannedResources.resources.length > 0 && <Button type="button" size="sm" variant="outline" onClick={() => setShowPlannedResources(true)}>{t("operationPlanning.resources", { defaultValue: "Planned resources" })} ({plannedResources.resources.length})</Button>}{cards.length > 0 && <Button type="button" size="sm" variant="outline" onClick={() => setShowJobProgress(true)}>{t("production.viewJobProgress")}</Button>}</div></div>
        {operationProgress && <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium">
          <span className="text-success">{t("production.completedOperationalProgress", { percent: operationProgress.completed_operational_percent })}</span>
          <span className="text-info">{t("production.completedFinancialProgress", { percent: operationProgress.completed_financial_percent })}</span>
        </div>}
        {operationProgressError && <p role="alert" className="mb-2 text-xs text-destructive">{t("production.operationProgressUnavailable")}: {operationProgressError}</p>}
        {cardsError ? <p role="alert" className="text-sm text-destructive">{cardsError}</p> : cards.length ? <div className="overflow-x-auto rounded-none border border-border"><table className="w-full text-start text-sm"><thead className="bg-muted/50 text-xs text-muted-foreground"><tr><th className="px-2 py-1.5 text-start">{t("production.operations")}</th><th className="px-2 py-1.5 text-start">{t("common.name")}</th><th className="px-2 py-1.5 text-start">{t("common.status")}</th><th className="px-2 py-1.5 text-end">{t("production.jobProgress")}</th><th className="px-2 py-1.5 text-end">{t("production.operationalProgress")}</th><th className="px-2 py-1.5 text-end">{t("production.financialProgress")}</th></tr></thead><tbody>{cards.map((card) => {
          const ui = JOB_CARD_STATUS_UI[card.status] || { labelKey: "production.statusUnknown", tone: "open" };
          const contribution = operationProgress?.rows?.find((row) => row.name === card.name);
          return <tr key={card.name} className="border-t border-border"><td className="p-2"><button type="button" className="text-start font-medium text-primary hover:underline" onClick={() => setSelectedCard(card)}>{card.operation || card.name}</button><span className="block text-xs text-muted-foreground">{card.workstation || "—"}</span></td><td className="p-2"><button type="button" className="text-start text-primary hover:underline" onClick={() => setSelectedCard(card)}>{card.name}</button></td><td className="p-2"><StatusBadge tone={ui.tone}>{t(ui.labelKey)}</StatusBadge></td><td className="p-2 text-end tabular-nums">{card.total_completed_qty || 0} / {card.for_quantity || 0}</td><td className="p-2 text-end tabular-nums"><span className={contribution?.completed_operational_percent ? "font-semibold text-success" : "text-muted-foreground"}>{contribution ? `${contribution.completed_operational_percent}%` : "—"}</span><span className="ms-1 text-muted-foreground">/ {contribution ? `${contribution.planned_operational_percent}%` : "—"}</span></td><td className="p-2 text-end tabular-nums"><span className={contribution?.completed_financial_percent ? "font-semibold text-info" : "text-muted-foreground"}>{contribution ? `${contribution.completed_financial_percent}%` : "—"}</span><span className="ms-1 text-muted-foreground">/ {contribution ? `${contribution.planned_financial_percent}%` : "—"}</span></td></tr>;
        })}</tbody></table></div> : <p className="text-sm text-muted-foreground">{!cardsLoaded ? t("common.loading") : (Number(fullDoc.docstatus) === 0 || canRelease) ? t("production.jobCardsAfterRelease") : t("production.noWorkOrderJobCards")}</p>}
      </section>
      <AppModal show={showPlannedResources} onClose={() => setShowPlannedResources(false)} title={t("operationPlanning.resources", { defaultValue: "Planned resources" })} width="lg"><PlannedResources resources={plannedResources.resources} /></AppModal>
        </div>
        <div className="min-w-0 space-y-2 p-3 md:overflow-y-auto">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-border pb-2 text-xs">
            <h2 className="text-sm font-semibold">{t("production.transferReview")}</h2>
            <span><span className="text-muted-foreground">{t("production.sourceWarehouse")}:</span> {fullDoc.source_warehouse || "—"}</span>
            <span><span className="text-muted-foreground">{t("production.wipWarehouse")}:</span> {fullDoc.wip_warehouse || "—"}</span>
          </div>
          {transferRequirement.order === doc.name && transferRequirement.error && <p role="alert" className="text-sm text-destructive">{transferRequirement.error}</p>}
          {transferQty === null && <TransferHistory key={doc.name} workOrder={doc.name} revision={transferRevision} canTransfer={canTransfer} transferBusy={busy !== null} onStartTransfer={() => runAction("startNext")} />}
      {transferQty !== null && <label className="flex max-w-sm items-center gap-3 text-sm font-medium">{t("production.transferQuantity")}<Input className="h-8 w-28" type="number" min="0" step="any" disabled={!!transferDoc} value={transferQty} onChange={(event) => setTransferQty(event.target.value)} /></label>}
      {transferError && <p role="alert" className="rounded-none border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{transferError}</p>}
      {transferDoc && Number(transferDoc.docstatus) === 1 && <section className="space-y-2 rounded-none border border-border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold">{t("production.transferResult")}</h3><p className="text-xs text-muted-foreground">{transferDoc.name}</p></div><Button type="button" variant="outline" size="sm" onClick={() => navigate(`/projects/print/Stock%20Entry/${encodeURIComponent(transferDoc.name)}`)}>{t("production.printTransfer")}</Button></div>{bundleErrors.length > 0 && <p role="alert" className="text-xs text-destructive">{t("production.trackingDetailsUnavailable")}: {bundleErrors.join(", ")}</p>}<div className="max-h-80 overflow-auto"><table className="w-full min-w-[400px] text-xs"><thead className="sticky top-0 bg-muted text-muted-foreground"><tr><th className="p-2 text-start">{t("production.item")}</th><th className="p-2 text-end">{t("production.transferQuantity")}</th><th className="p-2 text-start">{t("production.assignedTracking")}</th></tr></thead><tbody>{(transferDoc.items || []).map((row, index) => {
        const entries = bundleEntries[row.serial_and_batch_bundle] || [];
        const serials = [...new Set([...String(row.serial_no || "").split(/[\n,]/).map((value) => value.trim()), ...entries.map((entry) => entry.serial_no)].filter(Boolean))];
        const batches = [...new Set([row.batch_no, ...entries.map((entry) => entry.batch_no)].filter(Boolean))];
        const unavailable = row.serial_and_batch_bundle && bundleErrors.includes(row.serial_and_batch_bundle);
        return <tr key={row.name || index} className="border-t border-border align-top"><td className="break-words p-2 font-medium">{row.item_code}</td><td className="whitespace-nowrap p-2 text-end tabular-nums">{row.qty} {row.uom}</td><td className="break-all p-2">{unavailable ? row.serial_and_batch_bundle : <>{batches.map((batch) => <div key={`batch-${batch}`}>{t("production.transferBatch")}: {batch}</div>)}{serials.map((serial) => <div key={`serial-${serial}`}>{t("production.serialNumber")}: {serial}</div>)}{!batches.length && !serials.length && "—"}</>}</td></tr>;
      })}</tbody></table></div></section>}
      {transferQty !== null && Number(transferDoc?.docstatus) !== 1 && stockCheck?.qty === transferQty && <Tabs value={materialTab} onValueChange={setMaterialTab} className="space-y-3">
        <TabsList className="w-full"><TabsTrigger className="flex-1" value="available">{t("production.materialsAvailableTab")} ({availableMaterials.length})</TabsTrigger><TabsTrigger className="flex-1" value="unavailable">{t("production.materialsUnavailableTab")} ({unavailableMaterials.length})</TabsTrigger></TabsList>
        <TabsContent value="available" className="space-y-3">
      {transferDoc && <div className="flex flex-wrap items-baseline gap-x-2 border-b border-border py-1 text-xs"><p className="font-medium">{transferSaved ? transferDoc.name : t("production.transferUnsaved")}</p><p className="text-xs text-muted-foreground">{Number(transferDoc.docstatus) === 1 ? t("production.transferSubmitted") : transferSaved ? t("production.transferDraft") : t("production.transferReviewBeforeSave")}</p></div>}

        </TabsContent>
        <TabsContent value="unavailable"><p className="text-xs text-muted-foreground">{t(stockCheck.existing_draft ? "production.shortageExistingDraft" : "production.shortageHelp")}</p></TabsContent>
      </Tabs>}
      {transferQty !== null && Number(transferDoc?.docstatus) !== 1 && stockCheck?.qty === transferQty && <div className="space-y-2">
        {!transferDoc && <p className="text-xs text-muted-foreground">{t("production.partialMaterialTabsHelp")}</p>}
        {(materialTab === "available" ? availableMaterials : unavailableMaterials).length === 0 ? <p className="rounded-none border border-dashed border-border p-3 text-sm text-muted-foreground">{t(materialTab === "available" ? "production.noAvailableMaterials" : "production.noUnavailableMaterials")}</p> : <div className="max-h-[min(55vh,38rem)] overflow-auto rounded-none border border-border"><table className="w-full min-w-[400px] text-xs"><thead className="sticky top-0 bg-muted text-xs text-muted-foreground"><tr><th className="px-2 py-1.5 text-start">{t("production.materialAndWarehouse")}</th><th className="px-2 py-1.5 text-end">{t("production.stockRequired")}</th><th className="px-2 py-1.5 text-end">{t("production.stockAvailable")}</th><th className="px-2 py-1.5 text-end">{t("production.stockMissing")}</th></tr></thead><tbody>{(materialTab === "available" ? availableMaterials : unavailableMaterials).map((row) => {
          const missing = stockCheck.shortages.some((shortage) => shortage.item === row.item && shortage.warehouse === row.warehouse && shortage.uom === row.uom);
          return <tr key={`${row.item}-${row.warehouse}-${row.uom}`} className={`border-t border-border ${missing ? "bg-warning/10" : ""}`}><td className="px-2 py-1"><div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0"><span className="break-words font-medium">{row.item}</span><span className="text-muted-foreground">· {row.warehouse}</span>{missing && <span className="inline-flex items-center text-warning" title={t("production.stockMissing")}><TriangleAlert className="size-3.5" aria-hidden="true" /><span className="sr-only">{t("production.stockMissing")}</span></span>}</div>{transferDoc && (transferDoc.items || []).map((entry, index) => {
            const item = tracking[entry.item_code];
            if (entry.item_code !== row.item || entry.s_warehouse !== row.warehouse || (!Number(item?.has_batch_no) && !Number(item?.has_serial_no))) return null;
            const disabled = Number(transferDoc.docstatus) !== 0 || !!entry.serial_and_batch_bundle;
            const update = (values) => { setTransferDoc((current) => ({ ...current, items: current.items.map((value, i) => i === index ? { ...value, use_serial_batch_fields: 1, ...values } : value) })); setTransferDirty(true); };
            return <div key={entry.name || index} className="mt-1 flex min-w-0 flex-wrap items-start gap-1">{entry.serial_and_batch_bundle ? <span className="text-muted-foreground">{t("production.trackingBundle", { name: entry.serial_and_batch_bundle })}</span> : <TrackingPicker workOrder={doc.name} row={entry} item={item} disabled={disabled} onChange={update} />}</div>;
          })}</td><td className="whitespace-nowrap px-2 py-1 text-end tabular-nums">{row.required} {row.uom}</td><td className="whitespace-nowrap px-2 py-1 text-end tabular-nums">{row.available} {row.uom}</td><td className={`whitespace-nowrap px-2 py-1 text-end font-medium tabular-nums ${missing ? "text-warning" : ""}`}>{missing ? `${row.shortage} ${row.uom}` : "—"}</td></tr>;
        })}</tbody></table></div>}</div>}
        </div>
      </div>
    </ReviewSurface>
  );
}
