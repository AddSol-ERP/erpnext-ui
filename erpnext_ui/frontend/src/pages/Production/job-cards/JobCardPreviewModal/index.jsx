import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatProject, useProjectNames } from "../../useProjectNames";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { get, post, uploadFile } from "../../../../services/api";
import { getWorkflowActions, hasConfiguredWorkflow, submitDocument } from "../../../../lib/docTransition";
import { useToast } from "../../../../context/ToastContext";
import { useRole } from "../../../../context/RoleContext";
import AppModal from "../../../../components/AppModal";
import FilePicker from "../../../../components/Attachments/FilePicker";
import { StatusBadge } from "../../../../components/List/StatusBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { JOB_CARD_STATUS_UI, jobCardActionsFor } from "../../actions";
import JobCardMaterials from "./JobCardMaterials";
import JobMaterialRequests from "./JobMaterialRequests";
import { useJobMaterialRequests } from "./useJobMaterialRequests";
import JobCardCutting from "./JobCardCutting";
import JobCardActivities from "./JobCardActivities";
import JobCardTimer from "../JobCardTimer.jsx";
import { visibleApprovalRules } from "../visibleApprovalRules.js";
import { cuttingPlanPath, jobCardPath } from "../jobCardRoutes";
import {
  completeJobCard,
  pauseJobCard,
  resumeJobCard,
  startJobCard,
} from "../../jobActions";

/**
 * Chrome per action; the label comes from i18n at render time so an
 * admin-authored translation cannot drift from the button that fires it.
 */
const JOB_TAB_CLASS = "h-auto min-h-11 min-w-0 flex-1 gap-1 whitespace-normal break-words rounded-none border-0 border-b-2 border-transparent bg-transparent px-1 py-1 text-center text-[10px] font-medium sm:px-3 sm:text-xs text-muted-foreground shadow-none after:hidden hover:text-foreground data-[state=active]:border-primary data-[state=active]:bg-primary/10 data-[state=active]:text-primary data-[state=active]:shadow-none";

const ACTION_STYLE = {
  start: "",
  pause: "border-warning/40 bg-warning/10 text-warning hover:bg-warning/20",
  resume:
    "border-success/40 bg-success/10 text-success hover:bg-success/20",
  complete: "bg-success text-white hover:bg-success/85",
};

const ACTION_LABEL_KEY = {
  start: "production.startJob",
  pause: "production.pauseJob",
  resume: "production.resumeJob",
  complete: "production.completeJob",
};

const DONE_TOAST_KEY = {
  start: "production.jobStartedToast",
  pause: "production.jobPausedToast",
  resume: "production.jobResumedToast",
};

export default function JobCardPreviewModal({ show, doc, focusRule }) {
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    if (!show || !doc?.name) return;
    const params = new URLSearchParams();
    if (focusRule) params.set("rule", focusRule);
    navigate(`${jobCardPath(doc.name)}${params.size ? `?${params}` : ""}`, {
      state: { returnTo: location.pathname + location.search },
    });
  }, [show, doc?.name, focusRule, navigate, location.pathname, location.search]);
  return null;
}

function JobCardShell({ page, footer, children, ...props }) {
  if (!page) return <AppModal {...props} footer={footer}>{children}</AppModal>;
  return <div>{children}</div>;
}

export function JobCardDetails({ show, onClose, doc, onSuccess, focusRule, onBack, page = false, beforeNavigate, onDiscard, onPageActionsChange }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const toast = useToast();
  const { userRoles, currentUser, canReadReport } = useRole();
  const [activeTab, setActiveTab] = useState("work");
  const [requestItemFilter, setRequestItemFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [fullDoc, setFullDoc] = useState(null);
  const projectNames = useProjectNames([show ? fullDoc?.project : null]);
  const [approvalFiles, setApprovalFiles] = useState({});
  const [approvalLinks, setApprovalLinks] = useState({});
  const [linkEditors, setLinkEditors] = useState({});
  const [attachmentDetails, setAttachmentDetails] = useState({});
  const [approvalHistory, setApprovalHistory] = useState([]);
  const [historyError, setHistoryError] = useState("");
  const [approvalNotes, setApprovalNotes] = useState({});
  const [cuttingReady, setCuttingReady] = useState(null);
  const [jobWorkflow, setJobWorkflow] = useState({ name: "", configured: null, actions: [] });
  const [materialRequests, refreshMaterialRequests] = useJobMaterialRequests(show ? doc?.name : null);

  /** Complete is a two-step: the quantity is a measurement, so it is asked
   * for. This replaces the footer in place -- never a second dialog stacked
   * under this one (MEMORY §9.8e). */
  const [completing, setCompleting] = useState(false);
  const [qty, setQty] = useState("");

  const loadDoc = async () => {
    const res = await get(`resource/Job Card/${doc.name}`);
    setFullDoc(res.data);
    let events = [];
    try {
      const history = await get("method/erpnext_ui.api.get_job_card_approval_history", { name: doc.name });
      events = history.message || [];
      setApprovalHistory(events);
      setHistoryError("");
    } catch (error) {
      setApprovalHistory([]);
      setHistoryError(error.message || t("production.approvalHistoryError"));
    }
    const names = [...new Set([...(res.data.custom_approval_rules || []).map((rule) => rule.approval_attachment), ...events.map((event) => event.attachment)].filter(Boolean))];
    const files = await Promise.all(names.map(async (name) => {
      try { return [name, (await get(`resource/File/${encodeURIComponent(name)}`)).data]; }
      catch { return [name, null]; }
    }));
    setAttachmentDetails(Object.fromEntries(files));
  };

  useEffect(() => {
    if (!show) return;
    let active = true;
    get("method/erpnext_ui.api.get_cutting_plan_capability")
      .then((response) => { if (active) setCuttingReady(!!response.message?.available); })
      .catch(() => { if (active) setCuttingReady(false); });
    return () => { active = false; };
  }, [show]);

  useEffect(() => {
    if (show && doc) {
      // loadDoc only setStates after an awaited API response.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      loadDoc();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, doc]);

  useEffect(() => {
    if (!show || !fullDoc?.name || Number(fullDoc.docstatus) !== 0) return;
    let active = true;
    (async () => {
      const configured = await hasConfiguredWorkflow("Job Card");
      const transitions = configured ? await getWorkflowActions({ doctype: "Job Card", doc: fullDoc }) : { actions: [] };
      if (active) setJobWorkflow({ name: fullDoc.name, configured, actions: transitions.actions });
    })();
    return () => { active = false; };
  }, [show, fullDoc]);

  useEffect(() => {
    if (show && fullDoc && focusRule && activeTab === "work") {
      document.getElementById(`approval-rule-${focusRule}`)?.scrollIntoView({ block: "center" });
    }
  }, [show, fullDoc, focusRule, activeTab]);

  /** Closing also dismisses the in-place quantity editor, so reopening the
   * card (or the next one) starts from the summary, not from a stale form. */
  const close = () => {
    setCompleting(false);
    setActiveTab("work");
    setRequestItemFilter("");
    setQty("");
    setApprovalFiles({});
    setApprovalNotes({});
    setApprovalHistory([]);
    setHistoryError("");
    onClose();
  };

  /* ===============================
     ACTIONS
  ============================== */

  /**
   * Start / pause / resume only -- "complete" never comes here, because it
   * first asks for a quantity (see the footer). Every branch goes through
   * `jobActions.js`, which posts to `job_card.make_time_log`, the endpoint
   * desk itself uses. The previous version called `start_job` / `pause_job` /
   * `complete_job`, none of which exist in ERPNext v15, so all three buttons
   * failed with a generic "Action failed" (MEMORY §9.8q).
   */
  const handleAction = async (action) => {
    try {
      setLoading(true);

      if (action === "start") await startJobCard(doc.name);
      if (action === "pause") await pauseJobCard(doc.name);
      if (action === "resume") await resumeJobCard(doc.name);

      toast.success(t(DONE_TOAST_KEY[action]));
      await loadDoc();
      onSuccess && onSuccess();
      close();
    } catch (e) {
      // The server's own sentence ("Materials needs to be transferred to the
      // work in progress warehouse...") is what tells the operator what to do
      // next; the generic fallback hides it behind an unexplained failure.
      console.error(e);
      toast.error(e?.message || t("production.actionFailed"));
    } finally {
      setLoading(false);
    }
  };

  const outstanding = fullDoc
    ? Math.max(
        0,
        (fullDoc.for_quantity || 0) - (fullDoc.total_completed_qty || 0),
      )
    : 0;

  const parsedQty = qty.trim() === "" ? NaN : Number(qty);
  const qtyValid = Number.isFinite(parsedQty) && parsedQty >= 0;

  /** Seed the field with the outstanding quantity -- the case desk defaults
   * to too -- so "Complete" is one click for a full lot, and an override is
   * still one edit away. */
  const beginComplete = () => {
    if (activeTab !== "work") {
      if (beforeNavigate && !beforeNavigate()) return;
      onDiscard?.();
    }
    setActiveTab("work");
    setQty(String(outstanding));
    setCompleting(true);
  };

  const handleComplete = async () => {
    if (!qtyValid) return;
    try {
      setLoading(true);
      await completeJobCard(doc.name, parsedQty);
      toast.success(t("production.jobCompletedToast"));
      await loadDoc();
      setCompleting(false);
      onSuccess?.();
    } catch (e) {
      console.error(e);
      toast.error(e?.message || t("production.actionFailed"));
    } finally {
      setLoading(false);
    }
  };

  /* ===============================
     STATE LOGIC
  ============================== */

  // Driven by the shared matrix (actions.js), so this modal and the dashboard
  // can never disagree about which status offers which button. "On Hold" now
  // offers Resume -- it previously offered nothing, so a paused card had no
  // way back to work from this UI at all.
  const actions = fullDoc ? jobCardActionsFor(fullDoc.status) : [];
  const approvalPending = !!fullDoc?.custom_approval_stage && !fullDoc?.custom_approval_by;
  const newRules = fullDoc?.custom_approval_rules || [];
  const pending = newRules.filter((rule) => !rule.approved_by);
  const recorded = new Set(approvalHistory.map((event) => event.rule_reference));
  const snapshots = newRules.filter((rule) => rule.approved_by && !recorded.has(rule.name)).map((rule) => ({ name: `snapshot-${rule.name}`, instruction: rule.instruction_snapshot || rule.instruction, approval_point: rule.approval_point, perspective: rule.perspective, approval_role: rule.approval_role, approved_by: rule.approved_by, approved_at: rule.approved_at, attachment: rule.approval_attachment }));
  if (fullDoc?.custom_approval_by && !recorded.has("legacy")) snapshots.push({ name: "snapshot-legacy", instruction: fullDoc.custom_approval_reason, approval_point: fullDoc.custom_approval_stage, approval_role: fullDoc.custom_approval_role, approved_by: fullDoc.custom_approval_by, approved_at: fullDoc.custom_approval_at });
  const history = [...approvalHistory, ...snapshots];
  const canApprove = (role) => role === "All" ? !!currentUser && currentUser !== "Guest" : !!role && userRoles?.includes(role);
  const afterWorkRules = newRules.filter((rule) => rule.approval_point === "After Work");
  const logs = fullDoc?.time_logs || [];
  const workRecorded = logs.length > 0 && logs.every((row) => row.to_time) &&
    logs.reduce((total, row) => total + (Number(row.completed_qty) || 0), 0) + (Number(fullDoc?.process_loss_qty) || 0) >= Number(fullDoc?.for_quantity || 0);
  const visiblePending = visibleApprovalRules(newRules, workRecorded);
  // ERPNext marks a draft as Completed only after submission; a closed, fully
  // recorded quantity on a non-paused draft is the completion signal here.
  const readyToSubmit = workRecorded && Number(fullDoc?.for_quantity) > 0 && !["On Hold", "Cancelled"].includes(fullDoc?.status);
  const blocked = (action) => (approvalPending && (fullDoc.custom_approval_stage === "Before Start" || action === "complete")) ||
    (["start", "resume"].includes(action) && (newRules.some((rule) => !rule.approved_by && rule.approval_point === "Before Start") || (workRecorded && afterWorkRules.length > 0)));
  const approve = async (ruleName) => {
    try {
      setLoading(true);
      const selectedFile = typeof ruleName === "string" ? approvalFiles[ruleName] : null;
      if (selectedFile) {
        const body = new FormData();
        body.append("name", doc.name);
        body.append("rule_name", ruleName);
        body.append("remark", approvalNotes[ruleName] || "");
        body.append("file", selectedFile);
        await uploadFile("method/erpnext_ui.api.approve_operation_job_card", body);
      } else {
        await post("method/erpnext_ui.api.approve_operation_job_card", { name: doc.name, rule_name: typeof ruleName === "string" ? ruleName : undefined, remark: approvalNotes[typeof ruleName === "string" ? ruleName : "legacy"] || "", evidence_url: typeof ruleName === "string" ? approvalLinks[ruleName]?.trim() || undefined : undefined });
      }
      if (typeof ruleName === "string") setApprovalFiles((current) => { const next = { ...current }; delete next[ruleName]; return next; });
      if (typeof ruleName === "string") setApprovalLinks((current) => { const next = { ...current }; delete next[ruleName]; return next; });
      await loadDoc();
      onSuccess?.();
    } catch (e) {
      toast.error(e?.message || t("production.actionFailed"));
    } finally { setLoading(false); }
  };
  const release = async (action) => {
    try {
      setLoading(true);
      await submitDocument({ doctype: "Job Card", name: doc.name, doc: fullDoc, action });
      toast.success(t("production.jobCardSubmitted"));
      await loadDoc();
      onSuccess?.();
      close();
    } catch (e) { toast.error(e?.message || t("production.actionFailed")); }
    finally { setLoading(false); }
  };
  /* ===============================
     STATUS BADGE
  ============================== */

  const statusUi = fullDoc
    ? JOB_CARD_STATUS_UI[fullDoc.status] || {
        labelKey: "production.statusUnknown",
        tone: "open",
      }
    : null;

  /* ===============================
     CALCULATIONS
  ============================== */

  const progress = fullDoc?.for_quantity
    ? Math.round((fullDoc.total_completed_qty / fullDoc.for_quantity) * 100)
    : 0;

  /* ===============================
     UI
  ============================== */

  const footer = completing ? (
    <div className="flex w-full gap-2">
      <Button
        variant="outline"
        className="flex-1"
        disabled={loading}
        onClick={() => setCompleting(false)}
      >
        {t("common.cancel")}
      </Button>
      <Button
        className="flex-1 bg-success text-white hover:bg-success/85"
        disabled={loading || !qtyValid}
        onClick={handleComplete}
      >
        {loading ? t("production.processing") : t("production.completeConfirm")}
      </Button>
    </div>
  ) : (
    <div className={`flex w-full flex-wrap gap-2 ${readyToSubmit ? "justify-end" : ""}`}>
      {!readyToSubmit && actions.map((key) => (
        <Button
          key={key}
          variant={key === "start" || key === "resume" ? "default" : "outline"}
          className={`flex-1 ${ACTION_STYLE[key]}`}
          disabled={loading || blocked(key)}
          onClick={() =>
            key === "complete" ? beginComplete() : handleAction(key)
          }
        >
          {loading ? t("production.processing") : t(ACTION_LABEL_KEY[key])}
        </Button>
      ))}
      {readyToSubmit && Number(fullDoc?.docstatus) === 0 && jobWorkflow.name === fullDoc.name && jobWorkflow.configured === false && <Button disabled={loading || pending.length > 0 || approvalPending} onClick={() => release()}>{t("common.submit")}</Button>}
      {readyToSubmit && Number(fullDoc?.docstatus) === 0 && jobWorkflow.name === fullDoc.name && jobWorkflow.configured === true && jobWorkflow.actions.map((transition) => <Button key={`${transition.from}-${transition.action}-${transition.to}`} disabled={loading || pending.length > 0 || approvalPending} onClick={() => release(transition.action)}>{transition.action}</Button>)}
    </div>
  );

  const actionHandlers = useRef({});
  useEffect(() => {
    actionHandlers.current = { handleAction, beginComplete, handleComplete, release, cancelComplete: () => setCompleting(false) };
  });
  const pageActions = completing ? [
    { id: "cancelComplete", label: t("common.cancel"), variant: "btn-outline-secondary", disabled: loading },
    { id: "handleComplete", label: loading ? t("production.processing") : t("production.completeConfirm"), variant: "btn-primary", disabled: loading || !qtyValid },
  ] : [
    ...(!readyToSubmit ? actions.map(key => ({ id: "job", key, label: loading ? t("production.processing") : t(ACTION_LABEL_KEY[key]), variant: key === "start" || key === "resume" ? "btn-primary" : "btn-outline-primary", disabled: loading || blocked(key) })) : []),
    ...(readyToSubmit && Number(fullDoc?.docstatus) === 0 && jobWorkflow.name === fullDoc.name && jobWorkflow.configured === false ? [{ id: "release", label: t("common.submit"), variant: "btn-primary", disabled: loading || pending.length > 0 || approvalPending }] : []),
    ...(readyToSubmit && Number(fullDoc?.docstatus) === 0 && jobWorkflow.name === fullDoc.name && jobWorkflow.configured === true ? jobWorkflow.actions.map(transition => ({ id: "release", key: transition.action, label: transition.action, variant: "btn-primary", disabled: loading || pending.length > 0 || approvalPending })) : []),
  ];
  const actionsKey = JSON.stringify(pageActions);
  useEffect(() => {
    if (!page || !onPageActionsChange) return;
    onPageActionsChange(JSON.parse(actionsKey).map(action => ({ ...action, onClick: () => {
      if (action.id === "job") action.key === "complete" ? actionHandlers.current.beginComplete() : actionHandlers.current.handleAction(action.key);
      else if (action.id === "release") actionHandlers.current.release(action.key);
      else actionHandlers.current[action.id]();
    } })));
    return () => onPageActionsChange([]);
  }, [page, onPageActionsChange, actionsKey]);

  return (
    <JobCardShell
      page={page}
      show={show}
      onClose={close}
      contentClassName="h-[min(85vh,48rem)]"
      headerLeading={onBack && <Button type="button" variant="ghost" size="icon-sm" disabled={loading} onClick={close} aria-label={t("production.backToJobCards")} title={t("production.backToJobCards")}><ArrowLeft className="rtl:rotate-180" /></Button>}
      title={t("production.jobCardTitle", { name: doc?.name })}
      width="xl"
      footer={footer}
    >
      {!fullDoc ? (
        <div className="flex items-center justify-center gap-2 p-4 text-sm text-muted-foreground">
          <Spinner className="size-4 text-primary" />
          {t("common.loading")}
        </div>
      ) : (
        <>
        <JobCardTimer logs={fullDoc.time_logs} />
        <Tabs value={activeTab} onValueChange={(tab) => { if (tab !== activeTab && beforeNavigate && !beforeNavigate()) return; onDiscard?.(); setRequestItemFilter(""); setActiveTab(tab); }} className="w-full gap-0">
          <TabsList className="flex h-auto w-full min-w-0 shrink-0 items-stretch justify-start gap-0 rounded-none border-b border-border/60 bg-card p-0 group-data-horizontal/tabs:h-auto">
            <TabsTrigger className={JOB_TAB_CLASS} value="work">{t("production.workTab")} {visiblePending.length + (approvalPending ? 1 : 0) > 0 && `(${visiblePending.length + (approvalPending ? 1 : 0)})`}</TabsTrigger>
            <TabsTrigger className={JOB_TAB_CLASS} value="materials">{t("production.materialsTab")}</TabsTrigger>
            <TabsTrigger className={JOB_TAB_CLASS} value="material-requests">{t("production.materialRequestsTab")}</TabsTrigger>
            {Number(fullDoc.custom_cutting_required) === 1 && <TabsTrigger className={JOB_TAB_CLASS} value="cutting">{t("production.cuttingPiecesTab")}</TabsTrigger>}
            <TabsTrigger className={JOB_TAB_CLASS} value="activities">{t("production.activities")}</TabsTrigger>
            <TabsTrigger className={JOB_TAB_CLASS} value="history">{t("production.approvalHistory")} ({history.length})</TabsTrigger>
          </TabsList>
          <TabsContent value="work" className="m-0 flex flex-col gap-4 px-4 py-4">
          {(fullDoc.quality_inspection_template || fullDoc.quality_inspection) && <section className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3 text-sm">
            <div className="min-w-0"><p className="font-semibold">{t("quality.qualityInspection")}</p>{fullDoc.quality_inspection_template && <p className="break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">{fullDoc.quality_inspection_template}</p>}</div>
            <Button type="button" size="sm" variant="outline" onClick={() => {
              if (beforeNavigate && !beforeNavigate()) return;
              onDiscard?.();
              if (fullDoc.quality_inspection) navigate(`/quality/inspection/${encodeURIComponent(fullDoc.quality_inspection)}`);
              else {
                const params = new URLSearchParams({ inspection_type: "In Process", reference_type: "Job Card", reference_name: fullDoc.name, item_code: fullDoc.production_item || "", quality_inspection_template: fullDoc.quality_inspection_template || "" });
                if (fullDoc.serial_no) params.set("item_serial_no", fullDoc.serial_no);
                if (fullDoc.batch_no) params.set("batch_no", fullDoc.batch_no);
                navigate(`/quality/inspection/new?${params}`);
              }
            }}>{fullDoc.quality_inspection ? `${t("common.view")} · ${fullDoc.quality_inspection}` : `${t("common.new")} · ${t("quality.qualityInspection")}`}</Button>
          </section>}
          {!!afterWorkRules.length && workRecorded && newRules.some((rule) => !rule.approved_by) && <p role="status" className="text-sm font-semibold text-warning">{t("production.awaitingOperationApproval")}</p>}
          {(visiblePending.length > 0 || approvalPending) && <h3 className="text-sm font-semibold">{t("production.operationApprovals")}</h3>}
          {visiblePending.map((rule) => <div id={`approval-rule-${rule.name}`} key={rule.name} className="space-y-2 border-s-2 border-warning/70 bg-warning/5 px-3 py-2 text-sm">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"><span className="font-semibold">{rule.instruction_snapshot || rule.instruction}</span><span className="text-xs text-muted-foreground">{t("production.approvalPending")} · {rule.approval_point}{rule.perspective && ` · ${rule.perspective}`} · {t("production.approvalRole")}: {rule.approval_role}</span></div>
            {rule.note && <p className="text-xs text-muted-foreground">{rule.note}</p>}
            {Number(rule.attachment_required) === 1 && !approvalFiles[rule.name] && !approvalLinks[rule.name]?.trim() && <p className="text-xs text-muted-foreground">{t("production.approvalAttachmentHelp")}</p>}
            {canApprove(rule.approval_role) && <div className="flex flex-wrap items-center gap-2">
              <FilePicker label={t("attachments.addFiles")} disabled={loading} onSelect={(files) => { setApprovalFiles((current) => ({ ...current, [rule.name]: files[0] })); setApprovalLinks((current) => ({ ...current, [rule.name]: "" })); setLinkEditors((current) => ({ ...current, [rule.name]: false })); }} />
              <FilePicker camera label={t("attachments.camera")} accept="image/*" capture="environment" disabled={loading} onSelect={(files) => { setApprovalFiles((current) => ({ ...current, [rule.name]: files[0] })); setApprovalLinks((current) => ({ ...current, [rule.name]: "" })); setLinkEditors((current) => ({ ...current, [rule.name]: false })); }} />
              <Button type="button" size="sm" variant="outline" disabled={loading} onClick={() => { setApprovalFiles((current) => ({ ...current, [rule.name]: null })); setLinkEditors((current) => ({ ...current, [rule.name]: !current[rule.name] })); setApprovalLinks((current) => ({ ...current, [rule.name]: "" })); }}>{t("attachments.addLink")}</Button>
              {approvalFiles[rule.name] && <span className="min-w-0 max-w-full break-all text-xs" title={approvalFiles[rule.name].name}>{approvalFiles[rule.name].name}</span>}
              {linkEditors[rule.name] && <Input type="url" className="min-w-40 flex-1 basis-48" aria-label={t("attachments.linkUrl")} placeholder="https://" maxLength={2048} value={approvalLinks[rule.name] || ""} disabled={loading} onChange={(event) => setApprovalLinks((current) => ({ ...current, [rule.name]: event.target.value }))} />}
              <Input className="min-w-36 flex-1 basis-40" aria-label={t("production.approvalTransactionNote")} placeholder={t("production.approvalTransactionNote")} maxLength={1000} value={approvalNotes[rule.name] || ""} disabled={loading} onChange={(event) => setApprovalNotes((current) => ({ ...current, [rule.name]: event.target.value }))} />
              <Button type="button" size="sm" disabled={loading || (rule.approval_point === "After Work" && !workRecorded) || (Number(rule.attachment_required) === 1 && !approvalFiles[rule.name] && !approvalLinks[rule.name]?.trim())} onClick={() => approve(rule.name)}>{t("production.approveOperation")}</Button>
            </div>}
          </div>)}
          {approvalPending && <div id="approval-rule-legacy" className="space-y-1 border-s-2 border-warning/70 bg-warning/5 px-3 py-2 text-sm">
            <p className="font-semibold">{fullDoc.custom_approval_by ? t("production.approvalGranted") : t("production.approvalPending")} · {fullDoc.custom_approval_stage}</p>
            <p>{fullDoc.custom_approval_reason}</p>
            <p>{t("production.approvalRole")}: {fullDoc.custom_approval_role}</p>
            {!fullDoc.custom_approval_by && canApprove(fullDoc.custom_approval_role) && <label className="block text-xs">{t("production.approvalTransactionNote")}<Input className="mt-1" maxLength={1000} value={approvalNotes.legacy || ""} disabled={loading} onChange={(event) => setApprovalNotes((current) => ({ ...current, legacy: event.target.value }))} /></label>}
            {fullDoc.custom_approval_by ? <p>{t("production.approvedBy")}: {fullDoc.custom_approval_by} · {fullDoc.custom_approval_at}</p> :
              canApprove(fullDoc.custom_approval_role) && <Button type="button" size="sm" disabled={loading} onClick={approve}>{t("production.approveOperation")}</Button>}
          </div>}
          {/* The page already displays the job summary above the tabs. */}
          {!page && <><div className="flex items-center justify-between gap-2">
            <div className="text-lg font-semibold">{fullDoc.operation}</div>
            {statusUi && (
              <StatusBadge tone={statusUi.tone}>
                {t(statusUi.labelKey)}
              </StatusBadge>
            )}
          </div>

          {/* WORK ORDER */}
          <div className="text-xs text-muted-foreground">
            {t("production.workOrder")}: {fullDoc.work_order}
          </div>
          {fullDoc.production_item && <div className="text-sm"><span className="text-muted-foreground">{t("manufacturing.productionItem")}: </span><span className="font-medium">{fullDoc.production_item}</span>{fullDoc.item_name && fullDoc.item_name !== fullDoc.production_item && <span className="text-muted-foreground"> · {fullDoc.item_name}</span>}</div>}
          {fullDoc.project && <div className="break-words text-sm"><span className="text-muted-foreground">{t("production.projectFilter")}: </span>{formatProject(fullDoc.project, projectNames[fullDoc.project])}</div>}</>}
          {fullDoc.custom_cutting_required != null && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-3 text-sm">
            <span>{t("production.cuttingRequired")}: {t(Number(fullDoc.custom_cutting_required) ? "common.yes" : "common.no")}</span>
          </div>}
          {Number(fullDoc.custom_cutting_required) === 1 && canReadReport("manufacturing") && Number(fullDoc.docstatus) !== 2 && !["Completed", "Cancelled"].includes(fullDoc.status) && <div className="text-sm">
            <p className="mb-2 text-xs text-muted-foreground">{t("production.cuttingPlanHelp")}</p>
            {cuttingReady === false && <p role="status" className="mb-2 text-xs text-destructive">{t("production.cuttingPlanUnavailable")}</p>}
            <Button type="button" size="sm" variant="outline" disabled={loading || cuttingReady !== true} onClick={() => { if (beforeNavigate && !beforeNavigate()) return; const state = { cuttingJobCard: fullDoc.name, cuttingCompany: fullDoc.company, cuttingWorkOrder: fullDoc.work_order, cuttingProject: fullDoc.project }; close(); navigate(cuttingPlanPath(fullDoc.name), { state }); }}>{t("production.planCutting")}</Button>
          </div>}

          {/* COMPLETE — the quantity question, in place of the summary's
              action footer rather than on top of it. */}
          {completing && (
            <div className="space-y-1 border-t border-border/50 pt-3">
              <div className="mb-2 text-xs font-medium text-muted-foreground">
                {t("production.completeJobFor", { name: fullDoc.name })}
              </div>
              <label
                className="mb-1 block text-sm font-medium"
                htmlFor="job-card-complete-qty"
              >
                {t("production.completedQty")}
              </label>
              <Input
                id="job-card-complete-qty"
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                autoFocus
                value={qty}
                onChange={(e) => setQty(e.target.value)}
              />
              <div className="mt-1 text-xs text-muted-foreground">
                {t("production.outstandingQty", { qty: outstanding })}
              </div>
              {!qtyValid && (
                <div className="mt-1 text-xs text-destructive">
                  {t("production.invalidQty")}
                </div>
              )}
            </div>
          )}

          {/* The page displays progress in its summary. */}
          {!page && <div>
            <div className="mb-1 flex justify-between text-xs">
              <span>{t("production.progress")}</span>
              <span>
                {fullDoc.total_completed_qty || 0} /{" "}
                {fullDoc.for_quantity || 0}
              </span>
            </div>

            <Progress value={progress} className="h-2" />
          </div>}

          </TabsContent>
          <TabsContent value="materials" className="m-0 px-4 py-4"><JobCardMaterials workOrder={fullDoc.work_order} jobCard={fullDoc.name} requests={materialRequests} onRequestsChanged={refreshMaterialRequests} onViewRequests={(item) => { setRequestItemFilter(item); setActiveTab("material-requests"); }} /></TabsContent>
          <TabsContent value="material-requests" className="m-0 px-4 py-4"><JobMaterialRequests requests={materialRequests} jobCard={fullDoc.name} itemFilter={requestItemFilter} onClearFilter={() => setRequestItemFilter("")} /></TabsContent>
          {Number(fullDoc.custom_cutting_required) === 1 && <TabsContent value="cutting" className="m-0 px-4 py-4"><JobCardCutting jobCard={fullDoc.name} /></TabsContent>}
          <TabsContent value="activities" className="m-0 px-4 py-4"><JobCardActivities jobCard={fullDoc.name} onSaved={onDiscard} /></TabsContent>
          <TabsContent value="history" className="m-0 px-4 py-4">
          <section className="space-y-3" aria-label={t("production.approvalHistory")}>
            <h3 className="text-sm font-semibold">{t("production.approvalHistory")}</h3>
            {historyError && <p role="alert" className="text-xs text-destructive">{t("production.approvalHistoryError")}: {historyError}</p>}
            {!history.length ? <p className="text-xs text-muted-foreground">No approval transactions recorded yet.</p> : history.map((event) => <div key={event.name} className="space-y-1 border-b border-border/50 pb-3 text-xs">
              <p className="font-medium">{event.instruction || t("production.approvalGranted")} · {event.approval_point}{event.perspective ? ` · ${event.perspective}` : ""}</p>
              <p>{t("production.approvedBy")}: {event.approved_by} · {event.approved_at} · {event.approval_role}</p>
              {event.remark && <p>{t("production.approvalTransactionNote")}: {event.remark}</p>}
              {event.attachment && (attachmentDetails[event.attachment]?.file_url ? <a className="text-primary underline" href={attachmentDetails[event.attachment].file_url} target="_blank" rel="noreferrer">{t("production.approvalAttachment")}: {attachmentDetails[event.attachment].file_name}</a> : <p>{t("production.approvalAttachment")}: {event.attachment}</p>)}
            </div>)}
          </section>
          </TabsContent>
        </Tabs>
        </>
      )}
    </JobCardShell>
  );
}
