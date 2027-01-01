import { CONTAINER_TIER } from "../../config/containers";
import AppModal from "../AppModal";
import PlanningDocumentForm from "../../pages/Projects/PlanningDocumentForm";
import { operationPlanningBreadcrumbs, operationPlanningPath, routingSelection, scheduleAssignmentWithoutOperation, scheduleLinkFilters, scheduleRowFilters, RESOURCE_FIELDS } from "../../pages/Projects/operationPlanningContext";
import ScheduleSalesLineSelect from "../../pages/Projects/ScheduleSalesLineSelect";
import { applyPlannedApproval } from "../../pages/Production/projects/applyPlannedApproval";
import { inspectionFieldVisible } from "../../pages/Projects/bom/visibility";
import CuttingSourceRequest from "../../pages/Production/cutting/CuttingSourceRequest";
import CuttingWorkSession from "../../pages/Production/cutting/CuttingWorkSession";
import ProjectSalesItemSelect from "../../pages/Projects/bom/ProjectSalesItemSelect";
import { operationsEnabled, routingOperations, routingApprovalRules, operationFieldVisible } from "../../pages/Projects/bom/routing";
import { buildBomLayout, bomTableColumns } from "../../pages/Projects/bom/layout";
import BomForm from "../../pages/Projects/bom/BomForm";
import WorkOrderForm from "../../pages/Production/work-order/WorkOrderForm";
import { validatePlanningInspection, validatePlanningProduct } from "../../pages/Projects/bom/planningValidation";
import { buildProductionPlanLayout } from "../../pages/Production/projects/productionPlanLayout";
import ProductionPlanForm from "../../pages/Production/projects/ProductionPlanForm";
import { deskNewUrl, deskDocUrl } from "../../lib/deskUrl";
import { useCallback, useEffect, useState, useRef, useMemo } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ClipboardList,
  Link2,
  Paperclip,
  Table2,
  User,
} from "lucide-react";
import { useHeader } from "../../context/HeaderContext";
import { useToast } from "../../context/ToastContext";
import { get, post, uploadFile } from "../../services/api";
import { canSaveAndSubmitPlan, submitSavedPlan } from "../../pages/Production/projects/submitPlan";
import {
  deleteDocument,
  getWorkflowActions,
  resolveForwardActions,
  saveDocument,
  submitDocument,
  workflowActionLabelKey,
  hasConfiguredWorkflow,
} from "../../lib/docTransition";
import { useDocStatus } from "../../hooks/useDocStatus";
import { getApprovalMeta, getWorkflowMeta } from "../../lib/approvalMeta";
import { FormField } from "../FormField";
import FormSection from "../FormSection";
import ChildTable from "../ChildTable";
import ConfirmDialog from "../ConfirmDialog";
import FormErrorSummary from "../FormErrorSummary";
import FormStepper from "../FormStepper";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  countErrors,
  focusFirstError,
  validateRequired,
} from "../../lib/formValidation";
import {
  buildLayoutTree,
  sectionsAsTabs,
  resolveLayoutMode,
  buildSteps,
  sectionFieldNames,
  findGroupIndexForField,
} from "./buildLayout";
import { getFieldRenderer } from "./fieldTypes";
import { getDoctypeConfig } from "../../config/doctypes";
import { plainText, shortenText } from "../../lib/displayText";
import { fetchAttachmentConfig, fetchAttachments } from "../../lib/attachments";
import CuttingPlanAttachmentDialog from "../../pages/Production/cutting/CuttingPlanAttachmentDialog";
import { AttachDialog, RequiredAttachmentDialog } from "../Attachments";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { localDateISO, localTimeHHMM } from "../../utils/localDateTime";
import { applyStockEntryProject } from "./stockEntryAssignment";
import StockEntryReviewLayout from "../StockEntry/StockEntryReviewLayout";

/** Extract the hub name from the first segment of the current path. */
function useHub() {
  const location = useLocation();
  const segments = location.pathname.split("/").filter(Boolean);
  return segments[0] || "";
}

const SYSTEM_FIELDS = [
  "name", "owner", "creation", "modified", "modified_by",
  "idx", "docstatus", "amended_from", "amended_by",
  "_user_tags", "_comments", "_assign", "_liked_by",
  "doctype",
];

function localDateToday() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Pick a section header icon from the dominant field type in the section. */
function sectionIcon(section) {
  const fields = section?.fields || [];
  if (fields.some((f) => f.fieldtype === "Table")) return Table2;
  if (fields.some((f) => f.fieldtype === "Attach" || f.fieldtype === "Attach Image"))
    return Paperclip;
  if (fields.some((f) => f.fieldtype === "Date" || f.fieldtype === "Datetime"))
    return CalendarDays;
  if (fields.some((f) => f.fieldtype === "Link")) return Link2;
  if (fields.some((f) => /name|owner|employee|user/i.test(f.fieldname || "")))
    return User;
  return ClipboardList;
}

/* ===============================
   GENERIC FORM
   Adaptive layout: single | tabs | stepper
=============================== */
export default function GenericFormPage({ embedded, planningAccess }) {
  const routeParams = useParams();
  const { doctype, name } = embedded ? { doctype: embedded.doctype || "BOM", name: embedded.name || "new" } : routeParams;
  const hub = useHub();
  const routeLocation = useLocation();
  const location = embedded ? { ...routeLocation, state: embedded.initialState } : routeLocation;
  const sourceJobCard = new URLSearchParams(routeLocation.search).get("job_card") || "";
  const projectContext = planningAccess ? routeParams.project : new URLSearchParams(routeLocation.search).get("project") || "";
  const contextParams = new URLSearchParams();
  if (!planningAccess && projectContext) contextParams.set("project", projectContext);
  if (doctype === "Cutting Plan" && sourceJobCard) contextParams.set("job_card", sourceJobCard);
  const projectContextQuery = contextParams.size ? `?${contextParams}` : "";
  const navigate = useNavigate();
  const { setHeader, setShellMode } = useHeader();
  const toast = useToast();
  const { t } = useTranslation();

  const [meta, setMeta] = useState(null);
  const [showFullStockEntry, setShowFullStockEntry] = useState(false);
  // Set when the load() below throws. Without it a failed fetch only fired a
  // toast and left meta/doc null, so renderTabsTree([]) returned null and the
  // form body rendered BLANK with no way to recover (ListLayout's list view
  // already had error+Retry parity; this is the form half of that contract).
  const [loadError, setLoadError] = useState(null);
  // Bumped by the error panel's Retry button; the load effect keys on it.
  const [reloadTick, setReloadTick] = useState(0);
  const [childMeta, setChildMeta] = useState({});
  const [doc, setDoc] = useState({});
  const [dirty, setDirty] = useState(false);
  const [embeddedActions, setEmbeddedActions] = useState([]);
  const onEmbeddedDraftChange = embedded?.onDraftChange;
  useEffect(() => { if (embedded?.keepDraftOnClose && doc.doctype === "Production Plan") onEmbeddedDraftChange?.(doc); }, [doc, embedded, onEmbeddedDraftChange]);
  const [planCanSaveSubmit, setPlanCanSaveSubmit] = useState(false);
  const onEmbeddedDirtyChange = embedded?.onDirtyChange;
  useEffect(() => { onEmbeddedDirtyChange?.(dirty); }, [dirty, onEmbeddedDirtyChange]);

  // Always points at the newest document. The Save/Next/Submit buttons are
  // registered into the page toolbar by an effect that deliberately does not
  // depend on `doc` (re-running it on every keystroke would thrash the
  // toolbar). Those captured handlers therefore closed over the document as it
  // looked on an early render, so Save validated and POSTED stale data --
  // silently discarding the user's edits. Every handler must read through this
  // ref instead.
  const docRef = useRef(doc);


  // Synced in an effect rather than during render: the React Compiler lint rule
  // forbids mutating a ref while rendering. The handlers run after a commit
  // (clicks), so the ref is current by then.
  useEffect(() => {
    docRef.current = doc;
  }, [doc]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const scheduleSavePending = useRef(false);
  const [scheduleProjectName, setScheduleProjectName] = useState("");
  const [routingLoading, setRoutingLoading] = useState(false);
  const [ratesLoading, setRatesLoading] = useState(false);
  const [ratesError, setRatesError] = useState("");
  const [bomCurrencyResult, setBomCurrencyResult] = useState({ company: "", error: false });
  const [bomCurrencyRevision, setBomCurrencyRevision] = useState(0);
  const [ratesRevision, setRatesRevision] = useState(0);
  const routingRequest = useRef(0);
  const cuttingSourceRequest = useRef(0);
  useEffect(() => () => { routingRequest.current += 1; }, [doctype, name]);
  const [attachmentsEnabled, setAttachmentsEnabled] = useState(null);
  const [showAttachments, setShowAttachments] = useState(false);
  const [showCuttingSave, setShowCuttingSave] = useState(false);
  const [showBomReview, setShowBomReview] = useState(false);
  const [planningTableAction, setPlanningTableAction] = useState(null);
  const [resourceDialog, setResourceDialog] = useState(null);
  const [reviewResources, setReviewResources] = useState(false);
  const [planningReviewAction, setPlanningReviewAction] = useState(null);
  const [cuttingSavePending, setCuttingSavePending] = useState(false);
  const [initialAttachment, setInitialAttachment] = useState(null);
  const [errors, setErrors] = useState({});
  const [summary, setSummary] = useState("");
  // Section keys the user manually expanded (errors always force-expand via FormSection).
  // value: true = force open, false = force collapsed, undefined = auto default
  const [sectionOpenOverrides, setSectionOpenOverrides] = useState({});
  const calculateTimer = useRef(null);

  // Adaptive layout state
  const [activeTab, setActiveTab] = useState(0);
  const [activeStep, setActiveStep] = useState(0);
  const [maxReached, setMaxReached] = useState(0);

  const isNew = name === "new" || !name;
  const decodedDoctype = planningAccess ? doctype : decodeURIComponent(doctype);
  const planningSchedule = Boolean(planningAccess) && decodedDoctype === "Operation Schedule Plan";
  const predesignForm = decodedDoctype === "PreDesign Cost";
  const compactPlanningForm = planningSchedule || predesignForm;
  const listPath = `${planningAccess ? operationPlanningPath(projectContext) : `/${hub}`}/${encodeURIComponent(decodedDoctype)}`;
  const [planningPermissions, setPlanningPermissions] = useState({});
  useEffect(() => {
    if ((!planningAccess && !predesignForm) || !dirty) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [planningAccess, predesignForm, dirty]);
  const isBomForm = ["BOM", "UI BOM Template"].includes(decodedDoctype);
  const isWorkOrderForm = decodedDoctype === "Work Order";
  const decodedName = isNew ? null : planningAccess ? name : decodeURIComponent(name);

  useEffect(() => {
    let cancelled = false;
    fetchAttachmentConfig(decodedDoctype)
      .then((config) => {
        if (!cancelled) setAttachmentsEnabled(Boolean(config.enabled));
      })
      .catch(() => {
        if (!cancelled) setAttachmentsEnabled(false);
      });
    return () => {
      cancelled = true;
    };
  }, [decodedDoctype]);

  // Read-only lifecycle badge for the form header. Must sit after
  // `decodedDoctype` / `decodedName` are declared.
  const status = useDocStatus({ doctype: planningAccess ? undefined : decodedDoctype, doc });

  /**
   * Unsaved changes hide Submit, mirroring Frappe's `!doc.__unsaved` condition.
   *
   * Tracked from real user input rather than by diffing against the loaded
   * document: effects here also write to `doc` (employee scope defaults, the
   * debounced server-side calculation, auto-filled approvers), and those are
   * not edits. Diffing would report a freshly-opened form as dirty and leave
   * Submit permanently hidden.
   */
  const markDirty = useCallback(() => setDirty(true), []);

  const doctypeConfig = useMemo(
    () => getDoctypeConfig(decodedDoctype),
    [decodedDoctype],
  );

  const explicitLayout = planningAccess || predesignForm ? "single" : doctypeConfig?.form?.layout;
  const layoutMode = useMemo(() => {
    if (!meta) return "single";
    const resolved = resolveLayoutMode(meta, explicitLayout);
    return !isBomForm && !explicitLayout && sectionsAsTabs(buildLayoutTree(meta)).length > buildLayoutTree(meta).length ? "tabs" : resolved;
  }, [meta, explicitLayout, isBomForm]);

  const isEmbedded = Boolean(embedded);
  const isEmbeddedBom = isEmbedded && decodedDoctype === "BOM";
  const isProjectPlan = hub === "projects" && decodedDoctype === "Production Plan" && (!isNew || Boolean(embedded?.initialDoc));
  useEffect(() => {
    if (!isProjectPlan) return;
    let active = true;
    canSaveAndSubmitPlan().then((allowed) => { if (active) setPlanCanSaveSubmit(allowed); }).catch(() => { if (active) setPlanCanSaveSubmit(false); });
    return () => { active = false; };
  }, [isProjectPlan]);
  const tabsTree = useMemo(() => {
    if (!meta) return [];
    const tree = planningAccess || predesignForm ? buildLayoutTree(meta) : isProjectPlan
        ? buildProductionPlanLayout(meta, t)
        : isBomForm
          ? buildBomLayout(meta, t, { template: decodedDoctype === "UI BOM Template" })
          : explicitLayout === "stepper"
            ? buildLayoutTree(meta)
            : sectionsAsTabs(buildLayoutTree(meta));
    const mergedSectionNames = doctypeConfig?.form?.mergeSectionFieldnamesIntoFirstTab || [];
    if (tree.length > 1 && mergedSectionNames.length) {
      const firstTab = tree[0];
      const mergedTabs = tree.filter((tab, index) =>
        index > 0 && tab.sections.some((section) => mergedSectionNames.includes(section.fieldname)),
      );
      firstTab.sections = [
        ...firstTab.sections,
        ...mergedTabs.flatMap((tab) => tab.sections),
      ];
      for (let index = tree.length - 1; index > 0; index -= 1) {
        if (mergedTabs.includes(tree[index])) tree.splice(index, 1);
      }
    }
    const labelKeys = doctypeConfig?.form?.tabLabelKeys || [];
    return tree.map((tab, index) => labelKeys[index] ? { ...tab, label: t(labelKeys[index]) } : tab);
  }, [meta, decodedDoctype, isBomForm, explicitLayout, t, isProjectPlan, doctypeConfig, planningAccess, predesignForm]);

  const isStockReview = decodedDoctype === "Stock Entry" && new URLSearchParams(routeLocation.search).get("store_review") === "1";
  const compactStockReview = isStockReview && !showFullStockEntry;
  const hasCompactTabs = !compactPlanningForm && !planningAccess && tabsTree.length > 0 && !compactStockReview;
  useEffect(() => {
    if (embedded || loading || !hasCompactTabs) return undefined;
    setShellMode?.("tabbed-form");
    return () => setShellMode?.("default");
  }, [loading, hasCompactTabs, setShellMode, embedded]);

  const steps = useMemo(
    () => (layoutMode === "stepper" ? buildSteps(tabsTree) : []),
    [layoutMode, tabsTree],
  );

  const isReadOnly =
    (doc.docstatus ?? 0) >= 1 || Boolean(doctypeConfig?.readOnly) || Boolean(planningAccess && (loadError || (isNew ? !planningAccess.create : !planningPermissions.write)));

  const bomCurrencyPending = decodedDoctype === "BOM" && !loading && !isReadOnly && Boolean(doc.company) && !doc.currency && bomCurrencyResult.company !== doc.company;
  useEffect(() => {
    if (decodedDoctype !== "BOM" || loading || isReadOnly || !doc.company || doc.currency) return undefined;
    let active = true;
    const company = doc.company;
    get("method/frappe.client.get_value", { doctype: "Company", filters: JSON.stringify({ name: company }), fieldname: "default_currency" })
      .then((response) => {
        const currency = response.message?.default_currency;
        if (!currency) throw new Error("Company currency is missing");
        if (!active) return;
        if (!isNew && docRef.current.company === company && !docRef.current.currency) setDirty(true);
        setDoc((prev) => prev.company === company && !prev.currency ? { ...prev, currency, conversion_rate: 1 } : prev);
        setErrors((prev) => { const next = { ...prev }; delete next.currency; return next; });
        setBomCurrencyResult({ company, error: false });
      })
      .catch(() => { if (active) setBomCurrencyResult({ company, error: true }); });
    return () => { active = false; };
  }, [decodedDoctype, loading, isReadOnly, isNew, doc.company, doc.currency, bomCurrencyRevision]);

  const bomCostKey = JSON.stringify({
    company: doc.company, project: doc.project, currency: doc.currency,
    conversion_rate: doc.conversion_rate, rm_cost_as_per: doc.rm_cost_as_per,
    buying_price_list: doc.buying_price_list,
    set_rate_of_sub_assembly_item_based_on_bom: doc.set_rate_of_sub_assembly_item_based_on_bom,
    items: (doc.items || []).map((row) => [row.item_code, row.qty, row.uom, row.conversion_factor, row.bom_no, row.sourced_by_supplier, row.custom_chargeable_qty]),
  });
  useEffect(() => {
    if (decodedDoctype !== "BOM" || loading || isReadOnly || !dirty) return;
    let active = true;
    const timer = setTimeout(async () => {
      const current = docRef.current;
      setRatesLoading(false);
      if (!current.company || !current.currency || !current.items?.some((row) => row.item_code && Number(row.qty) > 0)) return;
      if (current.items.some((row) => row.item_code && row.uom && row.conversion_factor === 0)) return;
      if (current.rm_cost_as_per === "Price List" && !current.buying_price_list) return;
      setRatesLoading(true);
      setRatesError("");
      try {
        const response = await post("method/erpnext_ui.api.get_bom_material_rates", { doc: { ...current, doctype: "BOM" } });
        if (active) setDoc((prev) => ({ ...prev, items: prev.items.map((row, index) => {
          const priced = response.message?.items?.[index];
          if (!priced || priced.item_code !== row.item_code) return row;
          const updates = {};
          for (const key of ["item_name", "description", "uom", "stock_uom", "conversion_factor", "bom_no", "rate", "amount", "base_rate", "custom_pricing_uom", "custom_rate_per_pricing_uom", "custom_calculated_chargeable_qty"]) {
            if (priced[key] !== undefined) updates[key] = priced[key];
          }
          return { ...row, ...updates };
        }) }));
      } catch (error) { if (active) setRatesError(error.message); }
      finally { if (active) setRatesLoading(false); }
    }, 500);
    return () => { active = false; clearTimeout(timer); };
  }, [bomCostKey, decodedDoctype, loading, isReadOnly, dirty, ratesRevision]);

  /* ===============================
     FIELD CHANGE
  ============================== */
  const handleFieldChange = async (fieldname, value) => {
    if (isReadOnly) return;
    if (decodedDoctype === "BOM" && fieldname === "company" && value !== docRef.current.company) setBomCurrencyResult({ company: "", error: false });
    if (planningSchedule && fieldname === "routing") {
      const request = ++routingRequest.current;
      // LinkField commits a pick locally. Restore the previous link on cancel
      // or lookup failure, without marking the unchanged document dirty.
      const previous = docRef.current.routing;
      if (value) {
        setRoutingLoading(true);
        setDoc((prev) => ({ ...prev, routing: value }));
        let accepted = false;
        try {
          const { data } = await get(`resource/Routing/${encodeURIComponent(value)}`);
          const operations = data.operations || [];
          const names = [...new Set(operations.filter((row) => !row.custom_operation_head)
            .map((row) => row.operation).filter(Boolean))];
          const defaults = new Map();
          for (let i = 0; i < names.length; i += 50) {
            const result = await get("resource/Operation", {
              fields: JSON.stringify(["name", "custom_operation_head"]),
              filters: JSON.stringify([["name", "in", names.slice(i, i + 50)]]),
              limit_page_length: 50,
            });
            if (request !== routingRequest.current) return;
            for (const operation of result.data) defaults.set(operation.name, operation.custom_operation_head);
          }
          if (request !== routingRequest.current) return;
          const current = docRef.current;
          const templatePoints = new Map();
          const templateNames = [...new Set(operations.map((row) => row.custom_approval_template).filter(Boolean))];
          for (const name of templateNames) {
            const result = await get(`resource/UI%20Operation%20Approval%20Template/${encodeURIComponent(name)}`);
            templatePoints.set(name, result.data?.approval_point);
          }
          if (request !== routingRequest.current) return;
          const { missing, conflictingRules, schedule_items, resource_assignments, hasMappedOperations } = routingSelection(current, operations, defaults, templatePoints);
          if (missing.length) toast.warning(t("operationPlanning.missingHeads", { names: missing.join(", ") }));
          if (conflictingRules.length) toast.warning(t("operationPlanning.routingRuleConflict", { names: conflictingRules.join(", ") }));
          if (!hasMappedOperations) {
            if (!missing.length) toast.warning(t("operationPlanning.noOperations"));
            accepted = true;
            markDirty();
            setDoc((prev) => ({ ...prev, routing: value }));
            return;
          }
          const removed = (current.resource_assignments || []).length - resource_assignments.length;
          if (current.schedule_items?.length && !window.confirm(t("operationPlanning.replaceSchedule", { count: removed }))) return;
          accepted = true;
          markDirty();
          setDoc((prev) => ({ ...prev, routing: value, schedule_items, resource_assignments }));
          setErrors((prev) => { const next = { ...prev }; delete next.schedule_items; return next; });
        } catch (error) {
          if (request === routingRequest.current) toast.error(error.message || t("common.failedToLoad", { name: "Routing" }));
        } finally {
          if (request === routingRequest.current) {
            if (!accepted) setDoc((prev) => ({ ...prev, routing: previous }));
            setRoutingLoading(false);
          }
        }
        return;
      }
      setRoutingLoading(false);
    }
    const sourceRequest = decodedDoctype === "Cutting Plan" && fieldname === "source_serial_no" ? ++cuttingSourceRequest.current : null;
    markDirty();
    const clearedPlanningLinks = decodedDoctype === "Operation Schedule Plan" && value !== docRef.current[fieldname] ? {
      customer: ["quotation", "sales_order", "sales_order_item", "predesign_cost"],
      quotation: ["predesign_cost"],
      sales_order: ["predesign_cost", "customer", "sales_order_item"],
    }[fieldname] : undefined;
    const cleared = Object.fromEntries((clearedPlanningLinks || []).map((field) => [field, null]));
    setDoc((prev) => ({ ...prev, ...cleared, [fieldname]: value,
      ...(decodedDoctype === "Cutting Plan" && fieldname === "source_serial_no" && value !== prev.source_serial_no ? { source_length_mm: "", source_width_mm: "", source_weight_kg: "", source_measured_pricing_qty: "" } : {}),
      ...(decodedDoctype === "BOM" && fieldname === "project" && value !== prev.project ? { item: "", uom: "" } : {}),
      ...(decodedDoctype === "BOM" && fieldname === "company" && value !== prev.company ? { currency: "", conversion_rate: 1 } : {}),
      ...(isStockReview && fieldname === "project" ? { items: applyStockEntryProject(prev.items || [], value) } : {}),
      ...(isStockReview && fieldname === "items" && prev.project ? { items: applyStockEntryProject(value || [], prev.project) } : {}),
    }));
    if (errors[fieldname]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[fieldname];
        return next;
      });
    }

    if (decodedDoctype === "Operation Schedule Plan" && fieldname === "sales_order" && value) {
      try {
        const response = await get(`resource/Sales Order/${encodeURIComponent(value)}`);
        setDoc((prev) => prev.sales_order === value
          ? { ...prev, customer: response.data?.customer || null }
          : prev);
      } catch (error) {
        console.warn("Could not load the Sales Order customer:", error);
      }
    }

    if (decodedDoctype === "Cutting Plan" && fieldname === "source_serial_no" && value) {
      try {
        const response = await get("method/erpnext_ui.cutting_estimation.get_cutting_source_details", { serial_name: value });
        if (sourceRequest !== cuttingSourceRequest.current) return;
        const details = response.message || {};
        const selectedJobs = (docRef.current.job_cards || []).some((row) => row.job_card);
        if (selectedJobs && docRef.current.company && details.company && docRef.current.company !== details.company) toast.error(t("production.cuttingCompanyMismatch"));
        setDoc((prev) => prev.source_serial_no !== value ? prev : ({ ...prev,
          company: (prev.job_cards || []).some((row) => row.job_card) ? (prev.company || details.company || "") : (details.company || prev.company || ""),
          source_length_mm: prev.source_length_mm || details.length_mm || "",
          source_width_mm: prev.source_width_mm || details.width_mm || "",
          source_weight_kg: prev.source_weight_kg || details.weight_kg || "",
        }));
      } catch (error) { if (sourceRequest === cuttingSourceRequest.current) toast.error(error.message || t("production.cuttingSourceDetailsFailed")); }
    }

    if (isBomForm && ["routing", "with_operations"].includes(fieldname)) {
      const request = ++routingRequest.current;
      const previousDoc = docRef.current;
      const nextDoc = { ...previousDoc, [fieldname]: value };
      if (operationsEnabled(nextDoc) && nextDoc.routing && (fieldname === "routing" || !nextDoc.operations?.length)) {
        setRoutingLoading(true);
        try {
          const res = await get(`resource/Routing/${encodeURIComponent(nextDoc.routing)}`);
          if (!res.data) throw new Error("Routing could not be loaded");
          const operations = routingOperations(res.data);
          const approvalEnabled = decodedDoctype === "BOM" && meta?.some((field) => field.fieldname === "custom_approval_rules");
          const names = approvalEnabled ? [...new Set(operations.map((row) => row.operation).filter(Boolean))] : [];
          const defaults = await Promise.all(names.map(async (name) => {
            const operation = await get(`resource/Operation/${encodeURIComponent(name)}`);
            return [name, operation.data?.custom_approval_rules || []];
          }));
          const approvalRules = routingApprovalRules(operations, Object.fromEntries(defaults));
          if (request === routingRequest.current) {
            setDoc((prev) => prev.routing === nextDoc.routing && operationsEnabled(prev)
              ? { ...prev, operations, ...(approvalEnabled ? { custom_approval_rules: approvalRules } : {}) } : prev);
          }
        } catch (e) {
          if (request === routingRequest.current) {
            setDoc((prev) => ({ ...prev, routing: previousDoc.routing, operations: previousDoc.operations, ...(decodedDoctype === "BOM" ? { custom_approval_rules: previousDoc.custom_approval_rules } : {}) }));
            toast.error(e.message || t("common.failedToLoad", { name: "Routing" }));
          }
        } finally {
          if (request === routingRequest.current) setRoutingLoading(false);
        }
      } else {
        setRoutingLoading(false);
        if (fieldname === "routing" && !value) setDoc((prev) => ({ ...prev, operations: [], ...(decodedDoctype === "BOM" ? { custom_approval_rules: [] } : {}) }));
      }
    }

    // fetch_from auto-population
    if (meta && value) {
      const changedField = meta.find((f) => f.fieldname === fieldname);
      if (changedField?.fieldtype === "Link" && changedField.options) {
        const dependentFields = meta.filter(
          (f) => f.fetch_from && f.fetch_from.startsWith(fieldname + "."),
        );
        if (dependentFields.length > 0) {
          try {
            const res = await get(
              `resource/${changedField.options}/${encodeURIComponent(value)}`,
            );
            const linkedData = res.data || {};
            const updates = {};
            dependentFields.forEach((f) => {
              const sourceKey = f.fetch_from.split(".").slice(1).join(".");
              if (linkedData[sourceKey] !== undefined) {
                updates[f.fieldname] = linkedData[sourceKey];
              }
            });
            if (Object.keys(updates).length > 0) {
              setDoc((prev) => ({ ...prev, ...updates }));
            }
          } catch (e) {
            console.warn("fetch_from failed for ", fieldname, e);
          }
        }
      }
    }

    // Debounced server-side calculation (only for doctypes with tables)
    if (!compactPlanningForm && meta?.some((f) => f.fieldtype === "Table")) {
      if (calculateTimer.current) clearTimeout(calculateTimer.current);
      calculateTimer.current = setTimeout(() => {
        calculateServerSide();
      }, 1500);
    }
  };

  /* ===============================
     SERVER-SIDE CALCULATION
  ============================== */
  const calculateServerSide = async () => {
    if (isReadOnly || (decodedDoctype === "Cutting Plan" && isNew)) return;
    if (!meta?.some((f) => f.fieldtype === "Table")) return;

    try {
      const payload = { ...doc, doctype: decodedDoctype };
      SYSTEM_FIELDS.forEach((f) => delete payload[f]);
      const res = await post("method/frappe.client.validate", { doc: payload });
      const result = res.message || res.data;
      if (result) {
        setDoc((prev) => ({
          ...prev,
          total_qty: result.total_qty,
          total: result.total,
          net_total: result.net_total,
          total_taxes_and_charges: result.total_taxes_and_charges,
          grand_total: result.grand_total,
          rounded_total: result.rounded_total,
          in_words: result.in_words,
        }));
      }
    } catch (e) {
      console.warn("Server-side calculation failed:", e);
    }
  };

  /* ===============================
     VALIDATION
  ============================== */
  /** Jump to the tab/step that owns the first validation error. */
  const jumpToFirstErrorField = (errorMap) => {
    const firstField = Object.keys(errorMap).find((k) => errorMap[k]);
    if (!firstField) return;

    if (embedded) {
      const idx = findGroupIndexForField(tabsTree, firstField);
      setActiveTab(idx);
    } else if (layoutMode === "stepper" && steps.length) {
      setActiveTab(0);
      const idx = findGroupIndexForField(steps, firstField);
      setActiveStep(idx);
      setMaxReached((m) => Math.max(m, idx));
    } else if (tabsTree.length) {
      const idx = findGroupIndexForField(tabsTree, firstField);
      setActiveTab(idx);
    }
  };

  const applyErrors = (newErrors) => {
    setErrors(newErrors);
    const list = Object.values(newErrors).filter(Boolean);
    const valid = list.length === 0;
    const msg =
      list.length === 0
        ? ""
        : list.length > 1
          ? t("common.fixErrors")
          : list[0];
    setSummary(msg);
    if (!valid) {
      jumpToFirstErrorField(newErrors);
      toast.error(msg || t("common.fixToContinue"));
      requestAnimationFrame(() => focusFirstError(newErrors));
    }
    return valid;
  };

  /** Validate one stepper step; returns true when the step is complete. */
  const validateStep = (stepIndex) => {
    const step = steps[stepIndex];
    if (!step) return true;
    const stepErrors = validateRequired(docRef.current, step.fields, t);

    // Merge: clear previous errors on this step's fields, keep other steps'
    setErrors((prev) => {
      const next = { ...prev };
      const stepNames = new Set(step.fields.map((f) => f.fieldname));
      Object.keys(next).forEach((k) => {
        if (stepNames.has(k)) delete next[k];
      });
      Object.assign(next, stepErrors);
      return next;
    });

    const ok = Object.keys(stepErrors).length === 0;
    if (!ok) {
      const msg =
        Object.keys(stepErrors).length > 1
          ? t("common.fixErrors")
          : Object.values(stepErrors)[0];
      setSummary(msg);
      jumpToFirstErrorField(stepErrors);
      toast.error(msg || t("common.fixToContinue"));
      requestAnimationFrame(() => focusFirstError(stepErrors));
    } else {
      setSummary("");
    }
    return ok;
  };

  /** Full-form validate that also navigates to the failing group. */
  const validateAllAndJump = () => {
    if (!meta) return true;
    const newErrors = validateRequired(docRef.current, meta, t);
    if (decodedDoctype === "Operation Schedule Plan") {
      if (isNew && !docRef.current.sales_order) newErrors.sales_order = t("operationPlanning.salesOrderRequired");
      if (!docRef.current.sales_order_item) newErrors.sales_order_item = t("operationPlanning.salesLineRequired");
      if (planningSchedule && !docRef.current.schedule_items?.length) {
        newErrors.schedule_items = t("operationPlanning.scheduleRequired");
      }
      // Routing creates rows outside the row editor, bypassing its required-date checks.
      const missingDates = (docRef.current.schedule_items || []).findIndex(
        (row) => !row.start_date || !row.end_date,
      );
      if (planningSchedule && missingDates >= 0) {
        newErrors.schedule_items = t("operationPlanning.missingDates", { row: missingDates + 1 });
      }
      const invalidRow = (docRef.current.schedule_items || []).findIndex(
        (row) => row.start_date && row.end_date && row.end_date < row.start_date,
      );
      if (invalidRow >= 0) {
        newErrors.schedule_items = t("sales.costAndSchedule.validation.endBeforeStart", {
          row: invalidRow + 1,
        });
      }
    }
    if (decodedDoctype === "BOM") Object.assign(newErrors, validatePlanningInspection(docRef.current, t));
    if (decodedDoctype === "BOM" && docRef.current.rm_cost_as_per === "Price List" && !docRef.current.buying_price_list) newErrors.buying_price_list = t("bomCreation.buyingPriceListRequired");
    if (decodedDoctype === "BOM" && (docRef.current.items || []).some((row) => row.item_code && row.uom && row.conversion_factor === 0)) newErrors.items = t("bomCreation.uomConversionMissing");
    if (isEmbeddedBom) {
      Object.assign(newErrors, validatePlanningProduct(docRef.current, t));
      if (!(docRef.current.items || []).some((row) => row.item_code)) newErrors.items = t("bomPlanning.materialRequired");
      if (operationsEnabled(docRef.current) && !(docRef.current.operations || []).some((row) => row.operation)) newErrors.operations = t("bomPlanning.operationRequired");
    }
    return applyErrors(newErrors);
  };

  /* ===============================
     SAVE / SUBMIT / DELETE
  ============================== */
  const handleSave = async (cuttingFile = null, bomReviewed = false, submitAfterSave = false, planningReviewed = false) => {
    if (isReadOnly || routingLoading || ratesLoading || bomCurrencyPending || scheduleSavePending.current) return;
    if (planningSchedule && !planningReviewed) {
      setReviewResources(true);
      return;
    }
    if (decodedDoctype === "BOM" && !bomReviewed) { setShowBomReview(true); return; }
    if ((isProjectPlan || isWorkOrderForm) && !planningReviewed && Number(docRef.current.docstatus || 0) === 0) { setPlanningReviewAction({ submitAfterSave }); return; }
    if (decodedDoctype === "BOM" && docRef.current.company && !docRef.current.currency) {
      setShowBomReview(false);
      toast.error(t("bomReview.currencyError"));
      return;
    }
    if (!validateAllAndJump()) {
      if (planningReviewed) setPlanningReviewAction(null);
      if (decodedDoctype === "BOM" && !Object.keys(validatePlanningInspection(docRef.current, t)).length && !(docRef.current.rm_cost_as_per === "Price List" && !docRef.current.buying_price_list)) setShowBomReview(false);
      return;
    }
    if (decodedDoctype === "BOM") setShowBomReview(false);
    if (planningReviewed) setPlanningReviewAction(null);
    if (decodedDoctype === "Cutting Plan" && isNew && !cuttingFile) {
      setShowCuttingSave(true);
      return;
    }
    if (planningSchedule) scheduleSavePending.current = true;
    setSaving(true);
    let savedForSubmit = null;
    try {
      if (submitAfterSave && !await canSaveAndSubmitPlan()) throw new Error(t("productionPlanForm.saveSubmitUnavailable"));
      if (decodedDoctype === "Cutting Plan" && !isNew) {
        const files = await fetchAttachments(decodedDoctype, decodedName);
        if (!files.length) {
          setCuttingSavePending(true);
          setShowAttachments(true);
          return;
        }
      }

      const payload = { ...docRef.current };
      SYSTEM_FIELDS.forEach((f) => delete payload[f]);
      payload.doctype = decodedDoctype;
      if (isStockReview && payload.project) payload.items = applyStockEntryProject(payload.items || [], payload.project);
      if (isNew && decodedDoctype === "Purchase Order" && location.state?.projectContext && payload.project) {
        payload.items = (payload.items || []).map((row) => ({ ...row, project: row.project || payload.project }));
      }

      // One helper decides POST-for-create vs PUT-for-update, so a save can
      // never hit the execute_doc_method route by mistake.
      let saved;
      if (decodedDoctype === "Cutting Plan" && isNew) {
        const formData = new FormData();
        formData.append("doc", JSON.stringify(payload));
        formData.append("file", cuttingFile);
        const response = await uploadFile("method/erpnext_ui.cutting_attachment.create_with_attachment", formData);
        if (!response?.message?.name) throw new Error(t("common.saveFailed"));
        saved = { data: response.message };
      } else if (isNew && embedded?.saveDraft) {
        saved = { data: await embedded.saveDraft(payload) };
      } else {
        saved = await saveDocument({
          doctype: decodedDoctype,
          name: isNew ? undefined : decodedName,
          doc: payload,
          initialAttachment,
        });
      }

      if (submitAfterSave) {
        savedForSubmit = saved.data;
        if (!savedForSubmit?.name) throw new Error(t("manufacturing.planSaveMissingName"));
        await submitSavedPlan(savedForSubmit.name);
        setDirty(false);
        toast.success(t("common.submittedSuccess", { name: decodedDoctype }));
        if (embedded?.onSubmitted) embedded.onSubmitted(savedForSubmit.name);
        else if (embedded?.onSaved) embedded.onSaved(savedForSubmit);
        return;
      }

      setShowCuttingSave(false);
      setDirty(false);

      toast.success(
        isNew
          ? t("common.createdSuccess", { name: decodedDoctype })
          : t("common.updatedSuccess", { name: decodedDoctype }),
      );

      if (embedded) {
        embedded.onSaved(saved.data);
      } else {
        if (saved.data) setDoc(saved.data);
        if (isNew && saved.data?.name) {
          navigate(
            `${listPath}/${encodeURIComponent(saved.data.name)}${projectContextQuery}${isStockReview ? `${projectContextQuery ? "&" : "?"}store_review=1` : ""}`,
            { replace: true },
          );
        }
      }
    } catch (e) {
      console.error("Save failed:", e);
      if (submitAfterSave && savedForSubmit?.name) {
        setDirty(false);
        toast.error(t("productionPlanForm.savedSubmitFailed", { name: savedForSubmit.name, error: e.message || t("common.submitFailed") }));
        embedded?.onSaved?.(savedForSubmit);
      } else toast.error(e.message || t("common.saveFailed"));
      if (e.savedDocName) {
        navigate(
          `${listPath}/${encodeURIComponent(e.savedDocName)}${projectContextQuery}${isStockReview ? `${projectContextQuery ? "&" : "?"}store_review=1` : ""}`,
        );
      }
    } finally {
      scheduleSavePending.current = false;
      setSaving(false);
    }
  };

  /**
   * Workflow transitions available on this document right now.
   *
   * `get_transitions` returns [] for an unsaved document, so a new form simply
   * has none and falls through to the ordinary Submit.
   */
  const [transitions, setTransitions] = useState([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [hasWorkflow, setHasWorkflow] = useState(false);
  const [workflowChecked, setWorkflowChecked] = useState(false);

  const closeForm = () => {
    setConfirmClose(false);
    if (embedded) {
      embedded.onClose?.();
    } else {
      navigate(decodedDoctype === "Cutting Plan" && sourceJobCard ? `/production/job-cards/${encodeURIComponent(sourceJobCard)}` : `${listPath}${projectContextQuery}`);
    }
  };

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const [meta, configuredWorkflow] = await Promise.all([
        planningAccess ? getWorkflowMeta(decodedDoctype) : getApprovalMeta(decodedDoctype),
        hasConfiguredWorkflow(decodedDoctype),
      ]);
      if (cancelled) return;
      setHasWorkflow(Boolean(configuredWorkflow ?? meta?.hasWorkflow));
      // Until this resolves we cannot tell a Workflow doctype from a plain one,
      // and offering Submit on a Workflow doctype would bypass its first state.
      setWorkflowChecked(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [decodedDoctype, planningAccess]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const { actions } = decodedName && (!planningAccess || (hasWorkflow && doc.name === decodedName))
        ? await getWorkflowActions({
            doc: { doctype: decodedDoctype, name: decodedName },
          })
        : { actions: [] };

      if (!cancelled) setTransitions(actions);
    })();

    return () => {
      cancelled = true;
    };
  }, [decodedDoctype, decodedName, planningAccess, hasWorkflow, doc.name]);

  /** Apply one Workflow transition, or a plain submit when action is null. */
  const handleSubmit = async (docName, action = null) => {
    if (!validateAllAndJump()) return;
    setSaving(true);
    try {
      // `frappe.client.submit` takes the whole document, and a Workflow has to
      // be driven through `apply_workflow` so the state actually advances.
      await submitDocument({
        doctype: decodedDoctype,
        name: docName,
        action,
      });

      const labelKey = action ? workflowActionLabelKey(action) : null;
      toast.success(
        t("common.submittedSuccess", {
          name: labelKey ? t(labelKey) : action || decodedDoctype,
        }),
      );
      const project = docRef.current.project;
      if (embedded) {
        embedded.onSubmitted(docName);
      } else if (planningAccess) {
        navigate(listPath);
      } else if (hub === "projects" && project && ["Production Plan", "Work Order", "Stock Entry"].includes(decodedDoctype)) {
        navigate(`/projects/view/${encodeURIComponent(project)}/manufacturing?step=${decodedDoctype === "Production Plan" ? "plans" : "orders"}`);
      } else if (hub === "projects" && project) {
        navigate(`/projects/view/${encodeURIComponent(project)}`);
      } else {
        navigate(`${listPath}${projectContextQuery}`);
      }
    } catch (e) {
      console.error("Submit failed:", e);
      toast.error(e.message || t("common.submitFailed"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (docName) => {
    setSaving(true);
    try {
      await deleteDocument({ doctype: decodedDoctype, name: docName });
      toast.success(t("common.deletedSuccess", { name: decodedDoctype }));
      navigate(`${listPath}${projectContextQuery}`);
    } catch (e) {
      console.error("Delete failed:", e);
      toast.error(e.message || t("common.deleteFailed"));
    } finally {
      setSaving(false);
    }
  };

  /* ===============================
     STEP NAVIGATION
  ============================== */
  const handleNext = () => {
    if (activeStep >= steps.length - 1) return;
    if (!isReadOnly && !validateStep(activeStep)) return;
    const next = activeStep + 1;
    setActiveStep(next);
    setMaxReached((m) => Math.max(m, next));
    setSummary("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const requestClose = () => {
    if ((dirty && !embedded?.keepDraftOnClose) || initialAttachment?.files?.length || initialAttachment?.file) {
      setConfirmClose(true);
    } else {
      closeForm();
    }
  };

  const handleBack = () => {
    if (activeStep <= 0) return;
    setActiveStep(activeStep - 1);
    setSummary("");
  };

  const handleStepSelect = (idx) => {
    if (idx > maxReached) return;
    setActiveStep(idx);
    setSummary("");
  };

  /* ===============================
     NATIVE FORM REDIRECT
  ============================== */
  useEffect(() => {
    const cfg = getDoctypeConfig(decodedDoctype);
    if (cfg.nativeForm) {
      window.open(
        isNew ? deskNewUrl(decodedDoctype) : deskDocUrl(decodedDoctype, decodedName),
        "_blank",
      );
      navigate(`${listPath}${projectContextQuery}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ===============================
     LOAD METADATA + DOC
  ============================== */
  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const planningDocs = planningAccess
          ? (await get("method/frappe.desk.form.load.getdoctype", { doctype: decodedDoctype })).docs || []
          : null;
        const metaRes = planningDocs
          ? { data: planningDocs.find((entry) => entry.name === decodedDoctype) }
          : await get(`resource/DocType/${decodedDoctype}`);
        let bomMeta = null;
        if (decodedDoctype === "BOM") {
          try {
            const response = await get("method/addsol_devoltrans_custom.api.design_package.bom_form_metadata");
            bomMeta = response.message;
          } catch (error) {
            if (error.status !== 404 && error.status !== 417) throw error;
          }
        }
        let effectiveMeta = null;
        if (["Operation", "BOM", "Work Order"].includes(decodedDoctype)) {
          const response = await get("method/erpnext_ui.api.get_operation_approval_form_meta", { doctype: decodedDoctype });
          effectiveMeta = response.message;
        }
        const fields = effectiveMeta?.fields || bomMeta?.BOM?.fields || metaRes.data?.fields || [];
        if (planningAccess && !fields.length) throw new Error(t("common.failedToLoad", { name: decodedDoctype }));
        if (decodedDoctype === "Operation Schedule Plan" && !fields.some((field) => field.fieldname === "sales_order_item" && !field.hidden)) {
          throw new Error(t("operationPlanning.salesLineMetadataMissing"));
        }
        if (decodedDoctype === "Operation Schedule Plan" && !fields.some((field) => field.fieldname === "routing" && field.fieldtype === "Link" && field.options === "Routing" && !field.hidden)) {
          throw new Error(t("operationPlanning.routingMetadataMissing"));
        }
        setMeta(fields);

        const childMetaCache = {};
        const tableFields = fields.filter(
          (f) => f.fieldtype === "Table" && f.options,
        );
        await Promise.all(
          tableFields.map(async (tf) => {
            if (planningDocs) {
              const child = planningDocs.find((entry) => entry.name === tf.options);
              if (!child?.fields) throw new Error(t("common.failedToLoad", { name: tf.options }));
              childMetaCache[tf.options] = child.fields;
              return;
            }
            try {
              if (tf.options === "BOM Item" && bomMeta?.["BOM Item"]) {
                childMetaCache[tf.options] = bomMeta["BOM Item"].fields || [];
                return;
              }
              if (tf.options === "Work Order Operation") {
                try {
                  const response = await get("method/erpnext_ui.api.get_work_order_operation_meta");
                  childMetaCache[tf.options] = response.message?.fields || [];
                } catch (error) {
                  if (error.status !== 404 && error.status !== 417) throw error;
                  const response = await get(`resource/DocType/${tf.options}`);
                  childMetaCache[tf.options] = response.data?.fields || [];
                }
                return;
              }
              const childRes = await get(`resource/DocType/${tf.options}`);
              childMetaCache[tf.options] = childRes.data?.fields || [];
            } catch {
              childMetaCache[tf.options] = [];
            }
          }),
        );
        if (decodedDoctype === "Operation Schedule Plan" && !["before_start_template", "after_work_template"].every((name) => (childMetaCache["Operation Schedule Plan Item"] || []).some((field) => field.fieldname === name && field.fieldtype === "Link" && field.options === "UI Operation Approval Template" && !field.hidden))) {
          throw new Error(t("operationPlanning.approvalRuleMetadataMissing"));
        }
        setChildMeta(childMetaCache);

        const initialDoc = {};
        fields.forEach((f) => {
          if (
            SYSTEM_FIELDS.includes(f.fieldname) ||
            ["Section Break", "Column Break", "Tab Break", "Fold", "Page Break"].includes(
              f.fieldtype,
            )
          )
            return;
          // Keep every metadata field available for hydration on edit. Defaults
          // initialize new documents; saved values (including 0/null) own edits.
          if (isNew && f.default) {
            initialDoc[f.fieldname] = f.default;
          } else if (f.fieldtype === "Check") {
            initialDoc[f.fieldname] = 0;
          } else if (f.fieldtype === "Table") {
            initialDoc[f.fieldname] = [];
          } else {
            initialDoc[f.fieldname] = null;
          }
        });

        if (isNew && decodedDoctype === "Stock Entry") {
          const series = fields.find((field) => field.fieldname === "naming_series");
          if (!initialDoc.naming_series && typeof series?.options === "string") initialDoc.naming_series = series.options.split("\n").map((value) => value.trim()).find(Boolean) || null;
          if (!initialDoc.posting_date || initialDoc.posting_date === "Today") initialDoc.posting_date = localDateISO();
          if (!initialDoc.posting_time || initialDoc.posting_time === "Now") initialDoc.posting_time = localTimeHHMM();
        }

        if (!isNew && decodedName) {
          const docRes = await get(
            `resource/${decodedDoctype}/${encodeURIComponent(decodedName)}`,
          );
          const docData = docRes.data || {};
          if (planningSchedule && docData.project !== projectContext) {
            throw new Error(t("operationPlanning.projectMismatch"));
          }
          if (planningAccess) {
            const result = await get("method/frappe.client.get_doc_permissions", {
              doctype: decodedDoctype, docname: decodedName,
            });
            setPlanningPermissions(result.message?.permissions || {});
          }
          Object.keys(initialDoc).forEach((key) => {
            if (docData[key] !== undefined) {
              initialDoc[key] = docData[key];
            }
          });
          initialDoc.name = docData.name;
          initialDoc.docstatus = docData.docstatus;
        }

        if (isNew && embedded?.initialDoc) {
          Object.assign(initialDoc, embedded.initialDoc);
        }

        if (isNew && decodedDoctype === "Purchase Order" && location.state?.projectContext) {
          initialDoc.project = location.state.projectContext.project || "";
          initialDoc.company = location.state.projectContext.company || initialDoc.company;
        }
        if (planningSchedule || (isNew && projectContext && ["PreDesign Cost", "Operation Schedule Plan"].includes(decodedDoctype))) {
          initialDoc.project = projectContext;
          try {
            const projectRes = await get(`resource/Project/${encodeURIComponent(projectContext)}`);
            if (!initialDoc.company) initialDoc.company = projectRes.data?.company || null;
            if (planningSchedule) {
              setScheduleProjectName(projectRes.data?.project_name || "");
              if (!Number(initialDoc.docstatus)) {
                if (!initialDoc.customer) initialDoc.customer = projectRes.data?.customer || null;
                initialDoc.company = projectRes.data?.company || null;
              }
              if (isNew) initialDoc.sales_order = projectRes.data?.sales_order || null;
              if (isNew && !initialDoc.sales_order) {
                try {
                  const orders = await get("resource/Sales Order", {
                    fields: JSON.stringify(["name"]),
                    filters: JSON.stringify([["project", "=", projectContext], ["docstatus", "!=", 2]]),
                    limit_page_length: 2,
                  });
                  if (orders.data?.length === 1) initialDoc.sales_order = orders.data[0].name;
                } catch (error) {
                  console.warn("Could not load project Sales Orders:", error);
                }
              }
              if (isNew && !initialDoc.sales_order) initialDoc.customer = null;
              if (!Number(initialDoc.docstatus) && initialDoc.sales_order) {
                try {
                  const orderRes = await get(`resource/Sales Order/${encodeURIComponent(initialDoc.sales_order)}`);
                  initialDoc.customer = orderRes.data?.customer || initialDoc.customer || null;
                } catch (error) {
                  console.warn("Could not load the Sales Order customer:", error);
                }
              }
            }
          } catch (error) {
            if (planningSchedule) throw error;
            console.warn("Could not load the selected Project company:", error);
          }
        }

        if (isNew && hub === "projects" && decodedDoctype === "Project") {
          initialDoc.is_active = initialDoc.is_active || "Yes";
        }
        if (isNew && decodedDoctype === "PreDesign Cost" && !initialDoc.cost_date) {
          initialDoc.cost_date = localDateToday();
        }
        if (isNew && decodedDoctype === "Stock Entry" && location.state?.manufacturingTransfer) {
          Object.keys(initialDoc).forEach((key) => {
            if (location.state.manufacturingTransfer[key] !== undefined) initialDoc[key] = location.state.manufacturingTransfer[key];
          });
        }
        if (isNew && decodedDoctype === "Cutting Plan" && sourceJobCard) {
          let source = location.state?.cuttingJobCard === sourceJobCard ? { company: location.state.cuttingCompany, work_order: location.state.cuttingWorkOrder, project: location.state.cuttingProject } : null;
          if (!source) source = (await get(`resource/Job Card/${encodeURIComponent(sourceJobCard)}`)).data;
          initialDoc.company = source.company || null;
          initialDoc.job_cards = [{ job_card: sourceJobCard, work_order: source.work_order || "", project: source.project || "" }];
        }
        if (isNew && decodedDoctype === "Cutting Plan" && !initialDoc.company) {
          try {
            const response = await get("method/erpnext_ui.api.get_session_company");
            initialDoc.company = response.message || "";
          } catch (error) { console.warn("Failed to load the session Company:", error); }
        }
        if (isNew && decodedDoctype === "UI BOM Template" && location.state?.manufacturingCompany) {
          initialDoc.company = location.state.manufacturingCompany;
        }
        if (isNew && decodedDoctype === "BOM" && location.state?.bomSource) {
          const response = await get("method/erpnext_ui.api.get_project_bom_draft", {
            project: location.state.manufacturingProject,
            source_bom: location.state.bomSource,
            source_type: location.state.bomSourceType || "BOM",
          });
          const draft = response.message;
          if (!draft) throw new Error("BOM draft could not be loaded");
          Object.keys(initialDoc).forEach((key) => {
            if (draft[key] !== undefined) initialDoc[key] = draft[key];
          });
        }
        if (isNew && decodedDoctype === "BOM" && location.state?.manufacturingProject) {
          initialDoc.project = location.state.manufacturingProject;
          initialDoc.company = location.state.manufacturingCompany;
          if (Array.isArray(location.state.planningMaterials)) {
            initialDoc.items = location.state.planningMaterials.map((row) => ({ ...row }));
          }
          if (location.state.planningItem?.item_code) {
            initialDoc.item = location.state.planningItem.item_code;
            initialDoc.uom = location.state.planningItem.stock_uom || "";
            initialDoc.quantity = location.state.planningQuantity;
          }
        }
        if (isNew && decodedDoctype === "BOM" && !location.state?.bomSource) initialDoc.currency = "";
        if (isNew && decodedDoctype === "BOM" && !location.state?.bomSource) {
          initialDoc.rm_cost_as_per = "Valuation Rate";
          try {
            const response = await get("method/erpnext_ui.api.get_bom_default_buying_price_list");
            initialDoc.buying_price_list = response.message || "";
          } catch (error) { console.warn("Failed to load the default buying price list:", error); }
        }
        if (isNew && decodedDoctype === "PreDesign Cost" && !initialDoc.currency) {
          try {
            const response = await get("method/erpnext_ui.api.get_default_company_currency");
            initialDoc.currency = response.message || "";
          } catch (error) {
            // Currency remains editable; a failed default lookup must not
            // prevent opening the estimate form.
            console.warn("Failed to load default Company currency:", error);
          }
        }
        if (isNew && decodedDoctype === "Operation Schedule Plan" && !initialDoc.company) {
          try {
            const response = await get("method/erpnext_ui.api.get_session_company");
            initialDoc.company = response.message || "";
          } catch (error) {
            // Company remains editable; a failed default lookup must not
            // prevent opening the plan form.
            console.warn("Failed to load the session Company:", error);
          }
        }
        setDoc(initialDoc);
        setDirty(false);
        setActiveTab(0);
        setActiveStep(0);
        setMaxReached(0);
        setSectionOpenOverrides({});
      } catch (e) {
        console.error("Failed to load form:", e);
        setLoadError(e);
        toast.error(isEmbeddedBom && e.message ? e.message : t("common.failedToLoad", { name: decodedDoctype }));
        if (isNew && decodedDoctype === "BOM" && location.state?.bomSource) {
          navigate(`/projects/view/${encodeURIComponent(location.state.manufacturingProject)}/bom/create`, { replace: true });
        }
      } finally {
        setLoading(false);
      }
    };

    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doctype, name, projectContext, reloadTick]);

  /* ===============================
     HEADER + BOTTOM TOOLBAR ACTIONS
  ============================== */
  useEffect(() => {
    const hubName = hub ? hub.charAt(0).toUpperCase() + hub.slice(1) : "";
    const isStepper = layoutMode === "stepper" && steps.length > 1;
    const canGoBack = isStepper && activeStep > 0;
    const canGoNext = isStepper && activeStep < steps.length - 1;

    const actions = [];

    if (compactPlanningForm) {
      // Native printview checks document access again when the preview loads.
      actions.push({
        label: t("common.print"),
        variant: "btn-outline-primary",
        disabled: isNew || loading || Boolean(loadError) || doc.name !== decodedName || dirty || saving || routingLoading,
        onClick: () => navigate(`/${hub}/print/${encodeURIComponent(decodedDoctype)}/${encodeURIComponent(decodedName)}`,
          { state: { planningList: listPath + projectContextQuery } }),
      });
    }

    actions.push({
      label: t(decodedDoctype === "Cutting Plan" && sourceJobCard ? "production.backToJobCard" : embedded?.keepDraftOnClose ? "common.done" : "common.close"),
      variant: "btn-outline-primary",
      disabled: saving || loading,
      onClick: requestClose,
    });

    if (canGoBack) {
      actions.push({
        label: t("common.back"),
        variant: "btn-outline-primary",
        disabled: saving || loading,
        onClick: handleBack,
      });
    }
    if (canGoNext) {
      actions.push({
        label: t("common.next"),
        variant: "btn-outline-primary",
        disabled: saving || loading,
        onClick: handleNext,
      });
    }

    if ((!planningAccess || planningSchedule) && attachmentsEnabled && !(isNew && decodedDoctype === "Cutting Plan")) {
      actions.push({
        label: t("attachments.open"),
        variant: "btn-outline-primary",
        disabled: saving || loading,
        onClick: () => setShowAttachments(true),
      });
    }

    if (decodedDoctype === "BOM" && !isReadOnly) {
      actions.push({ label: t("bomCreation.refreshRates"), variant: "btn-outline-primary",
        disabled: saving || loading || ratesLoading,
        onClick: () => { markDirty(); setRatesRevision((value) => value + 1); },
      });
    }
    if (!isReadOnly && !(isProjectPlan && planCanSaveSubmit)) {
      actions.push({
        label: saving ? t("common.saving") : t("common.save"),
        variant: "btn-success",
        disabled: saving || loading || routingLoading || ratesLoading || bomCurrencyPending,
        onClick: () => handleSave(),
      });
    }
    if (isProjectPlan && planCanSaveSubmit && !isReadOnly && Number(doc.docstatus || 0) === 0 && (isNew || dirty)) {
      actions.push({ kind: "forward", label: t("productionPlanForm.saveAndSubmit"), variant: "btn-primary",
        disabled: saving || loading, onClick: () => handleSave(null, false, true) });
    }

    // Frappe's own rule (toolbar.js can_submit): no Submit for a document that
    // does not exist yet, none while it has unsaved changes, and none at all on
    // a Workflow doctype -- there the transition actions replace it, and a plain
    // submit would skip the first approval state.
    const { showSubmit, showTransitions } = resolveForwardActions({
      isEdit: !isNew,
      isSubmitted: Number(doc.docstatus) !== 0,
      isDirty: dirty || (planningSchedule && routingLoading),
      hasWorkflow,
      workflowChecked,
      transitionCount: transitions.length,
    });

    if (showTransitions || (showSubmit && (!planningAccess || (planningSchedule && planningPermissions.submit)))) {
      // One button per Workflow transition; unrecognised action names are shown
      // verbatim, exactly as the backend's Action Master has them.
      (showTransitions ? transitions : [{ action: null }]).forEach((tr, i) => {
        const labelKey = tr.action ? workflowActionLabelKey(tr.action) : null;
        actions.push({
          kind: "forward",
          label: tr.action
            ? labelKey
              ? t(labelKey)
              : tr.action
            : saving
              ? t("common.submitting")
              : t("common.submit"),
          variant: i === 0 ? "btn-primary" : "btn-outline-primary",
          disabled: saving || loading,
          onClick: () => handleSubmit(doc.name, tr.action),
        });
      });
    }

    if (!isNew && doc.docstatus === 0 && !isReadOnly && !planningAccess && !predesignForm) {
      actions.push({
        label: t("common.delete"),
        variant: "btn-outline-danger",
        disabled: saving || loading,
        onClick: () => setConfirmDelete(true),
      });
    }

    if (planningSchedule && !isNew && Number(doc.docstatus) === 1 && doc.project && doc.sales_order_item) {
      actions.push({ label: t("manufacturing.startFromSchedule", { defaultValue: "Start Production Planning" }), variant: "btn-primary",
        disabled: dirty || saving || loading,
        onClick: () => navigate(`/projects/view/${encodeURIComponent(doc.project)}/manufacturing?operation_plan=${encodeURIComponent(doc.name)}`),
      });
    }

    if (!isNew && decodedDoctype === "Project") {
      actions.push({
        label: t("projects.overview"),
        variant: "btn-outline-primary",
        disabled: dirty || saving || loading,
        onClick: () => navigate(`/projects/view/${encodeURIComponent(docRef.current.name)}`),
      });
    }

    const errorCount = countErrors(errors);
    const focusFirstErr = () => {
      requestAnimationFrame(() => focusFirstError(errors));
    };
    const titleField = doctypeConfig.form?.titleField;
    const rawDocTitle = titleField ? doc[titleField] : doc.name;
    const docTitle = titleField
      ? shortenText(
          doctypeConfig.form?.titleFieldIsHtml
            ? plainText(rawDocTitle)
            : rawDocTitle,
          doctypeConfig.form?.titleMaxLength,
        ) || doc.name || decodedDoctype
      : doc.name || decodedDoctype;

    if (embedded) {
      // Mirror the same workflow-aware toolbar into the embedded form.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setEmbeddedActions(actions.filter((action) => action.label !== t("common.delete")));
      return undefined;
    }
    setHeader({
      status: planningSchedule
        ? { label: t(`operationPlanning.${["draft", "submitted", "cancelled"][doc.docstatus ?? 0]}`),
          tone: ["neutral", "complete", "danger"][doc.docstatus ?? 0] }
        : planningAccess
        ? doc.name && { label: t(`operationPlanning.${decodedDoctype === "Operation Head" ? (Number(doc.disabled) ? "disabled" : "enabled") : (Number(doc.is_active) ? "active" : "inactive")}`),
          tone: (decodedDoctype === "Operation Head" ? Number(doc.disabled) === 0 : Number(doc.is_active) === 1) ? "complete" : "danger" }
        : status,
      title: planningSchedule ? t("sales.costAndSchedule.tiles.operationSchedulePlan.title") : isNew
        ? t("common.createNew", { name: decodedDoctype })
        : docTitle,
      subtitle: planningSchedule ? (scheduleProjectName || projectContext) : isNew
        ? t("common.createNew", { name: decodedDoctype })
        : t("common.editing", { name: decodedDoctype }),
      breadcrumbs: [
        ...((planningAccess || (projectContext && decodedDoctype === "PreDesign Cost")) ? operationPlanningBreadcrumbs(t, projectContext, scheduleProjectName) : [
          { label: t("common.home"), path: "/" },
          { label: hubName, path: `/${hub}` },
        ]),
        {
          label: decodedDoctype,
          path: `${listPath}${projectContextQuery}`,
        },
        { label: isNew ? t("common.new") : docTitle },
      ],
      actions,
      errorCount,
      onErrorsClick: errorCount > 0 ? focusFirstErr : undefined,
    });
    return () => setHeader({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    doctype,
    name,
    hub,
    projectContext,
    doc,
    loading,
    saving,
    routingLoading,
    ratesLoading,
    bomCurrencyPending,
    layoutMode,
    activeStep,
    steps.length,
    isReadOnly,
    t,
    errors,
    transitions,
    confirmDelete,
    attachmentsEnabled,
    status,
    workflowChecked,
    planCanSaveSubmit,
    dirty,
    initialAttachment,
    planningPermissions,
    doc.disabled,
    doc.is_active,
    doc.team_name,
    scheduleProjectName,
    loadError,
  ]);

  /* ===============================
     RENDER HELPERS
  ============================== */
  const renderField = (field, value = doc[field.fieldname]) => {
    const Renderer = getFieldRenderer(field.fieldtype);
    const configuredReadOnly = !isNew && doctypeConfig?.readOnlyFields?.includes(field.fieldname);
    const planningItemLocked = decodedDoctype === "BOM" && Boolean(location.state?.planningItem);
    const fieldDisabled = (planningSchedule && (saving || routingLoading || ["project", "company", "customer"].includes(field.fieldname))) || isReadOnly || Boolean(field.read_only) || Boolean(configuredReadOnly) || (planningItemLocked && ["project", "item"].includes(field.fieldname));
    if (decodedDoctype === "Operation Schedule Plan" && field.fieldname === "sales_order_item") {
      return <ScheduleSalesLineSelect order={doc.sales_order} value={value} disabled={fieldDisabled} required={!isReadOnly} error={errors[field.fieldname]} onChange={(row) => handleFieldChange(field.fieldname, row)} />;
    }
    if (decodedDoctype === "BOM" && field.fieldname === "item") {
      return <ProjectSalesItemSelect project={doc.project || ""} value={doc.item} disabled={fieldDisabled} showOrderLines onSelect={(row) => {
        handleFieldChange("item", row?.item_code || "");
        setDoc((prev) => ({ ...prev, uom: row?.stock_uom || "" }));
      }} />;
    }
    return (
      <Renderer
        key={field.fieldname}
        field={field}
        nameField={field.options === "Project" && (planningAccess || isWorkOrderForm || isProjectPlan) ? "project_name" : undefined}
        filters={planningSchedule ? scheduleLinkFilters(field.fieldname, doc) : planningAccess && field.fieldname === "parent_operation_head"
          ? (doc.name ? { name: ["!=", doc.name] } : undefined) : undefined}
        value={value}
        onChange={(val) => handleFieldChange(field.fieldname, val)}
        error={errors[field.fieldname]}
        disabled={fieldDisabled}
      />
    );
  };

  const renderSectionFields = (fields, fillTable = false, parentScroll = false, displayValues = {}, totals = false) => {
    const rows = [];
    let currentRow = [];

    fields.forEach((field) => {
      if ((planningAccess || predesignForm) && field.fieldname === "naming_series" && !field.options?.includes("\n")) return;
      if (isBomForm && (!operationFieldVisible(field.fieldname, doc) || !inspectionFieldVisible(field.fieldname, doc))) return;
      if (decodedDoctype === "BOM" && field.fieldname === "custom_approved_vendor_files" && Number(doc.custom_avl_applicable) !== 1) return;
      const ft = field.fieldtype;

      if (["Section Break", "Column Break", "Tab Break", "Fold", "Page Break"].includes(ft)) {
        if (ft === "Column Break" && currentRow.length > 0) {
          rows.push(currentRow);
          currentRow = [];
        }
        return;
      }

      if (ft === "Table") {
        if (currentRow.length > 0) {
          rows.push(currentRow);
          currentRow = [];
        }
        rows.push([field]);
        return;
      }

      currentRow.push(field);
    });

    if (currentRow.length > 0) rows.push(currentRow);

    return (
      <div className={fillTable ? "flex min-h-0 flex-1 flex-col" : undefined}>
        {rows.map((row, rowIdx) => {
          if (row.length === 1 && row[0].fieldtype === "Table") {
            const cf = row[0];
            if (["BOM", "Work Order"].includes(decodedDoctype) && cf.fieldname === "custom_approval_rules") return null;
            const childFields =
              cf.options && childMeta[cf.options] ? childMeta[cf.options] : [];
            const editableChildFields = childFields.filter((field) => field.fieldname && !(planningSchedule && cf.options === "Operation Schedule Plan Item" && field.fieldname === "approval_template") && !(decodedDoctype === "Routing" && field.fieldname === "custom_approval_template") && !(decodedDoctype === "BOM" && ["custom_approval_template", "custom_before_start_template", "custom_after_work_template"].includes(field.fieldname)) && !(decodedDoctype === "Stock Entry" && cf.options === "Stock Entry Detail" && field.fieldname === "custom_store_job_card") && (!field.hidden || (cf.options === "UI Operation Approval Rule" && field.fieldname === "operation_row" && ["BOM", "Work Order"].includes(decodedDoctype))) && !(["BOM Operation", "Work Order Operation"].includes(cf.options) && ["custom_approval_stage", "custom_approval_role", "custom_approval_reason"].includes(field.fieldname)) && !(cf.options === "UI Operation Approval Rule" && decodedDoctype === "Operation" && ["operation", "operation_row"].includes(field.fieldname)) && !["Section Break", "Column Break", "Tab Break", "Fold", "Page Break", "HTML", "Button"].includes(field.fieldtype) && !["parent", "parenttype", "parentfield", "idx", "custom_estimated_chargeable_qty", "custom_estimated_pricing_amount"].includes(field.fieldname));
            const listChildFields = editableChildFields.filter((field) => field.in_list_view || field.reqd);
            return (
              <div key={rowIdx} className={fillTable ? "flex min-h-0 flex-1 flex-col" : compactStockReview ? "" : "mb-3"}>
                {["BOM", "Work Order"].includes(decodedDoctype) && ["BOM Operation", "Work Order Operation"].includes(cf.options) && !meta?.some((field) => field.fieldname === "custom_approval_rules") && <p role="status" className="mb-2 rounded border border-warning/40 bg-warning/10 p-2 text-sm">{t("production.approvalFieldsMissing")}</p>}
                <ChildTable
                  headerTarget={(planningSchedule && cf.fieldname === "schedule_items") || (predesignForm && cf.fieldname === "items") ? planningTableAction : undefined}
                  fillHeight={fillTable}
                  parentScroll={compactPlanningForm || parentScroll || (compactStockReview && cf.options === "Stock Entry Detail")}
                  validateChange={planningSchedule && cf.fieldname === "schedule_items" ? (rows) => {
                    const orphan = scheduleAssignmentWithoutOperation(rows, doc.resource_assignments);
                    if (orphan) toast.error(t("operationPlanning.removeAssignmentsFirst", { operation: orphan }));
                    return !orphan;
                  } : undefined}
                  responsiveCards={(compactStockReview && cf.options === "Stock Entry Detail") || (isWorkOrderForm && cf.options === "Work Order Item")}
                  workOrderMaterialRows={isWorkOrderForm && cf.options === "Work Order Item"}
                  company={doc.company}
                  defaultSourceWarehouse={doc.source_warehouse}
                  singleScrollOperationEditor={isWorkOrderForm && cf.options === "Work Order Operation"}
                  operationSchedule={isWorkOrderForm && cf.options === "Work Order Operation" ? { salesOrder: doc.sales_order, salesOrderItem: doc.sales_order_item, name: doc.custom_operation_schedule_plan } : undefined}
                  onApplyPlannedRule={isWorkOrderForm && cf.options === "Work Order Operation" && !isReadOnly ? (operationName, template, operation) => {
                    const selectedRules = typeof template === "string" ? template : template?.point ? `${template.point}: ${template.value || t("operationPlanning.noApprovalRule")}` : [template?.before_start_template, template?.after_work_template, template?.approval_template].filter(Boolean).join(", ");
                    if (!window.confirm(t("operationPlanning.confirmPlannedRule", { operation, rule: selectedRules || t("operationPlanning.noApprovalRule") }))) return;
                    try {
                      const changes = applyPlannedApproval(docRef.current, operationName, template);
                      markDirty();
                      setDoc((current) => ({ ...current, ...changes }));
                    } catch (error) { toast.error(error.message); }
                  } : undefined}
                  simplifiedMaterialEditor={(compactStockReview && cf.options === "Stock Entry Detail") || (isWorkOrderForm && cf.options === "Work Order Item") || (isEmbedded && isProjectPlan && cf.options === "Material Request Plan Item")}
                  allowRowCancel={decodedDoctype === "Cutting Plan" || planningSchedule}
                  resourceFields={planningSchedule && ["plan_resource_assignments", "resource_assignments"].includes(cf.fieldname) ? RESOURCE_FIELDS : undefined}
                  inlineVendorFiles={decodedDoctype === "BOM" && cf.options === "BOM Approved Vendor File"}
                  inlineBomFields={decodedDoctype === "BOM"}
                  precisionDoctype={decodedDoctype === "BOM" ? cf.options : undefined}
                  routingOperationEditor={decodedDoctype === "Routing" && cf.options === "BOM Operation"}
                  title={isEmbedded && isProjectPlan && cf.fieldname === "mr_items" ? t("productionPlanForm.materials") : cf.label}
                  operationRules={["BOM Operation", "Work Order Operation"].includes(cf.options) ? doc.custom_approval_rules || [] : undefined}
                  approvalChoiceOverride={decodedDoctype === "BOM" && cf.options === "BOM Operation"}
                  onOperationRulesChange={["BOM Operation", "Work Order Operation"].includes(cf.options) && meta?.some((field) => field.fieldname === "custom_approval_rules") ? (value) => handleFieldChange("custom_approval_rules", value) : undefined}
                  approvalOperations={cf.options === "UI Operation Approval Rule" && ["BOM", "Work Order"].includes(decodedDoctype) ? doc.operations || [] : undefined}
                  bomAttachments={decodedDoctype === "BOM" && cf.fieldname === "items" && attachmentsEnabled}
                  bomName={decodedName}
                  scheduleAttachments={planningSchedule && cf.fieldname === "schedule_items" && attachmentsEnabled}
                  scheduleName={!isNew && !dirty ? decodedName : null}
                  workOrderAttachments={isWorkOrderForm && cf.options === "Work Order Operation"}
                  workOrderAttachmentsEnabled={attachmentsEnabled}
                  workOrderName={!isNew && !dirty ? decodedName : null}
                  totalField={decodedDoctype === "BOM" && cf.fieldname === "items" ? (bomTableColumns(cf.options, childFields)?.includes("amount") ? "amount" : "custom_purchase_amount") : undefined}
                  calculateBasePriceAmount={decodedDoctype === "PreDesign Cost" && cf.fieldname === "items"}
                  dateRangeFields={decodedDoctype === "Operation Schedule Plan" && cf.options === "Operation Schedule Plan Item"
                    ? { start: "start_date", end: "end_date", errorKey: "sales.costAndSchedule.validation.endBeforeStart" }
                    : undefined}
                  currency={doc.currency}
                  compactFields={(compactStockReview && cf.options === "Stock Entry Detail" ? ["item_code", "item_name", "qty", "uom", "s_warehouse", "t_warehouse", "project", "custom_store_work_order", "serial_no", "batch_no"] : null) || (isBomForm && bomTableColumns(cf.options, childFields)) || (isWorkOrderForm && cf.options === "Work Order Item" ? ["item_code", "item_name", "required_qty", "stock_uom", "source_warehouse", "transferred_qty", "consumed_qty", "operation"].filter((name) => editableChildFields.some((field) => field.fieldname === name)) : isEmbedded && isProjectPlan && cf.options === "Material Request Plan Item" ? ["item_code", "item_name", "required_bom_qty", "actual_qty", "quantity", "uom", "warehouse"].filter((name) => editableChildFields.some((field) => field.fieldname === name)) : cf.options === "Work Order Operation" ? ["operation", "workstation", "time_in_mins", "custom_preferred_start", "custom_preferred_end", "planned_start_time", "planned_end_time"].filter((name) => editableChildFields.some((field) => field.fieldname === name)) : (listChildFields.length ? listChildFields : editableChildFields.slice(0, 4)).map((field) => field.fieldname))}
                  pricingSide={decodedDoctype === "BOM" && cf.options === "BOM Item" ? "buying" : ["Purchase Order", "Purchase Receipt", "Purchase Invoice", "Supplier Quotation", "Material Request"].includes(decodedDoctype) ? "buying" : ["Sales Order", "Sales Invoice", "Delivery Note", "Quotation", "POS Invoice"].includes(decodedDoctype) ? "selling" : undefined}
                  columns={editableChildFields
                    .map((c) => ({
                      field: c.fieldname,
                      fieldtype: c.fieldtype,
                      label: c.label,
                      default: ((decodedDoctype === "PreDesign Cost" && cf.options === "PreDesign Cost Item") || (decodedDoctype === "BOM" && cf.options === "BOM Item")) && c.fieldname === "qty"
                        ? "1"
                        : decodedDoctype === "Cutting Plan" ? c.default : undefined,
                      type:
                        isWorkOrderForm && cf.options === "Work Order Operation" && c.fieldname === "description" && c.fieldtype === "Text Editor"
                          ? "richtext"
                          : c.fieldtype === "Attach" || c.fieldtype === "Attach Image"
                          ? "attach"
                          : c.fieldtype === "Check"
                          ? "checkbox"
                          : c.fieldtype === "Datetime"
                            ? "datetime"
                            : c.fieldtype === "Date"
                              ? "date"
                          : c.fieldtype === "Select"
                            ? "select"
                            : c.fieldtype === "Int" ||
                                c.fieldtype === "Float" ||
                                c.fieldtype === "Currency"
                              ? "number"
                              : c.fieldtype === "Link"
                                ? "link"
                                : "text",
                      options: c.options,
                      filters: planningSchedule ? scheduleRowFilters(c.fieldname, cf.fieldname, doc) : ["custom_approval_template", "custom_before_start_template", "custom_after_work_template"].includes(c.fieldname) ? { enabled: 1, ...(c.fieldname === "custom_before_start_template" ? { approval_point: "Before Start" } : c.fieldname === "custom_after_work_template" ? { approval_point: "After Work" } : {}) } : decodedDoctype === "Cutting Plan" && c.fieldname === "job_card" ? (cf.options === "Cutting Plan Piece" ? { name: ["in", (doc.job_cards || []).map((row) => row.job_card).filter(Boolean)] } : { ...(doc.company ? { company: doc.company } : {}), custom_cutting_required: 1, docstatus: ["!=", 2], status: ["not in", ["Completed", "Cancelled"]] }) : undefined,
                      required: c.reqd,
                      readOnly: !!c.read_only || (isStockReview && cf.options === "Stock Entry Detail" && c.fieldname === "project" && !!doc.project),
                      fetchFrom: decodedDoctype === "PreDesign Cost" && cf.options === "PreDesign Cost Item"
                        ? ({ line_type: "cost_head.line_type", uom: "cost_head.uom" }[c.fieldname] || c.fetch_from)
                        : c.fetch_from,
                      hideInEditor: decodedDoctype === "PreDesign Cost" && cf.options === "PreDesign Cost Item"
                        && ["line_type", "uom"].includes(c.fieldname),
                    }))}
                  attachmentDoctype={decodedDoctype}
                  attachmentDocname={!isNew ? decodedName : undefined}
                  value={doc[cf.fieldname] || []}
                  onChange={(val) => handleFieldChange(cf.fieldname, val)}
                  disabled={isReadOnly || (planningSchedule && (saving || routingLoading)) || !!cf.read_only || (cf.fieldname === "operations" && routingLoading)}
                />
              </div>
            );
          }

          return (
            <div
              key={rowIdx}
              className={totals ? "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5" : "mb-2 grid grid-cols-1 gap-2 md:grid-cols-12"}
            >
              {row.map((field) => {
                const isBomProductRow = decodedDoctype === "BOM" && row.some((entry) => entry.fieldname === "item") && row.some((entry) => entry.fieldname === "quantity");
                const colClass = totals ? "min-w-0" :
                  field.workOrderGrid ? "min-w-0 md:col-span-6 lg:col-span-4" :
                  planningSchedule && field.fieldname === "sales_order_item" ? "min-w-0 md:col-span-12" :
                  planningSchedule && row.some((entry) => entry.fieldname === "project") ? "min-w-0 md:col-span-4" :
                  isBomProductRow && field.fieldname === "item"
                    ? "md:col-span-6 lg:col-span-8"
                    : isBomProductRow && ["quantity", "uom"].includes(field.fieldname)
                      ? "md:col-span-3 lg:col-span-2"
                    : row.length >= 3
                    ? "md:col-span-6 lg:col-span-4 xl:col-span-3"
                    : row.length === 2
                      ? "md:col-span-6"
                      : "md:col-span-12";
                if (field.hidden || (planningSchedule && field.fieldname === "work_order" && !doc.sales_order)) return null;

                return (
                  <div key={field.fieldname} className={`${decodedDoctype === "BOM" && field.fieldname === "item" ? "min-w-0 " : ""}${isBomForm && decodedDoctype !== "BOM" && field.fieldname === "item" ? "md:col-span-12" : colClass}`}>
                    {field.fieldtype === "Check" || (decodedDoctype === "Operation Schedule Plan" && field.fieldname === "sales_order_item") ? (
                      renderField(field)
                    ) : (
                      <FormField
                        label={field.label}
                        required={(Boolean(field.reqd) || (decodedDoctype === "Operation Schedule Plan" && isNew && ["sales_order", "sales_order_item"].includes(field.fieldname)) || (decodedDoctype === "BOM" && field.fieldname === "quality_inspection_template" && Number(doc.inspection_required) === 1)) && !isReadOnly}
                        name={field.fieldname}
                        htmlFor={field.fieldname}
                        error={errors[field.fieldname]}
                      >
                        {renderField(field, displayValues[field.fieldname])}
                        {isStockReview && field.fieldname === "project" && <p className="mt-1 text-xs text-muted-foreground">{t("store.giveItems.projectAppliesToItems")}</p>}
                      </FormField>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    );
  };

  const sectionErrorCount = (section) => {
    if (!section?.fields?.length) return 0;
    let n = 0;
    section.fields.forEach((f) => {
      if (f?.fieldname && errors[f.fieldname]) n += 1;
    });
    return n;
  };

  const sectionHasErrors = (section) => sectionErrorCount(section) > 0;

  // Auto: first section open by default when few sections; rest collapsed
  // when >2. Sections with errors always open (FormSection).
  const sectionDefaultOpen = (section, index, total) => {
    if (sectionHasErrors(section)) return true;
    if (isBomForm && index < 2) return true;
    if (total <= 2) return true;
    return index === 0;
  };

  const renderSectionCard = (section, key, sectionIndex = 0, total = 1, fillTable = false, sectionTab = false, displayValues) => {
    if (!section.fields.length) return null;
    const secKey = key ?? section.label;
    const errorCount = sectionErrorCount(section);
    const hasErr = errorCount > 0;
    const defaultOpen = sectionDefaultOpen(section, sectionIndex, total);
    const override = sectionOpenOverrides[secKey];
    const open = hasErr ? true : override !== undefined ? override : defaultOpen;

    return (
      <FormSection
        key={secKey}
        hoverable={!(isWorkOrderForm || (isEmbedded && isProjectPlan))}
        title={section.label}
        description={section.description}
        action={planningSchedule && secKey === "schedule_section" ? <div className="flex w-full min-w-0 flex-wrap items-end gap-2 md:w-auto md:justify-end">
          <FormField className="min-w-0 flex-1 sm:min-w-56 sm:flex-none sm:w-64" label={t("operationPlanning.fetchFromRouting")} htmlFor="routing" error={errors.routing}>
            {renderField(meta?.find((field) => field.fieldname === "routing") || { fieldname: "routing", fieldtype: "Link", options: "Routing" })}
          </FormField>
          {!isReadOnly && <div className="shrink-0" ref={setPlanningTableAction} />}
        </div> : !isReadOnly && predesignForm && secKey === "details" ? <div className="ms-auto" ref={setPlanningTableAction} /> : section.action}
        headerClassName={compactPlanningForm ? (section.headerDivider ? "border-b border-border pb-3" : undefined) : compactStockReview || isWorkOrderForm || (isEmbedded && isProjectPlan) ? "border-b border-border pb-2" : isBomForm || section.headerDivider ? "border-b border-border pb-3" : undefined}
        actionClassName={section.headerDivider || (planningSchedule && secKey === "schedule_section") ? "w-full justify-center md:w-auto md:justify-end" : undefined}
        icon={sectionIcon(section)}
        className={`${compactPlanningForm || compactStockReview || isBomForm || isWorkOrderForm || (isEmbedded && isProjectPlan) ? "mb-0 ring-0 hover:shadow-none" : "mb-3"} ${compactStockReview || isWorkOrderForm || (isEmbedded && isProjectPlan) ? "p-2" : ""} ${sectionIndex > 0 ? "border-t border-border/70" : ""} ${fillTable ? "flex min-h-0 flex-1 flex-col" : ""}`}
        contentClassName={fillTable ? "flex min-h-0 flex-1 flex-col" : section.contentClassName}
        collapsible={!sectionTab}
        defaultOpen={defaultOpen}
        errorCount={errorCount}
        open={open}
        onOpenChange={(next) => {
          setSectionOpenOverrides((prev) => ({ ...prev, [secKey]: next }));
        }}
      >
        {renderSectionFields(section.fields, fillTable, (decodedDoctype === "BOM" && ["bom-dialog-operations", "bom-dialog-scrap", "bom-dialog-exploded"].includes(secKey)) || (isWorkOrderForm && ["work-order-materials", "work-order-dialog-requirements", "work-order-dialog-operations", "work-order-dialog-additional"].includes(secKey)) || (isEmbedded && isProjectPlan && secKey.startsWith("production-plan-")), displayValues, predesignForm && secKey === "section_totals")}
      </FormSection>
    );
  };

  const renderMetadata = () => (
    <dl className="grid grid-cols-1 gap-4 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
      {[[t("common.id"), doc.name], [t("common.created"), doc.creation], [t("common.modified"), doc.modified], [t("common.owner"), doc.owner]].map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="mb-1 text-xs font-semibold text-muted-foreground">{label}</dt>
          <dd className="break-words text-foreground">{!isNew && value ? value : "—"}</dd>
        </div>
      ))}
    </dl>
  );

  const renderTabsTree = (tabList, stepper = false) => {
    if (!tabList.length) return null;

    return (
      <Tabs
        value={String(activeTab)}
        onValueChange={(v) => {
          setActiveTab(Number(v));
          setSummary("");
        }}
        className="min-h-0 w-full flex-1 gap-0 overflow-hidden bg-card"
      >
        <TabsList
          variant="default"
          className="h-auto w-full shrink-0 justify-start gap-0 overflow-x-auto rounded-none border-b border-border/60 bg-card p-0"
        >
          {tabList.map((tab, i) => {
            const names = sectionFieldNames(tab.sections);
            const errCount = names.filter((n) => errors[n]).length;
            return (
              <TabsTrigger
                key={tab.id}
                value={String(i)}
                className="min-h-9 flex-none gap-2 rounded-none border-0 border-b-2 border-transparent bg-transparent px-3 py-1 text-xs font-medium text-muted-foreground shadow-none after:hidden hover:text-foreground data-[state=active]:border-primary data-[state=active]:bg-primary/10 data-[state=active]:text-primary data-[state=active]:shadow-none"
              >
                {tab.label || (tabList.length === 1 ? t("common.details") : t("common.tab", { n: i + 1 }))}
                {errCount > 0 && (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold tabular-nums text-destructive-foreground">
                    {errCount}
                  </span>
                )}
              </TabsTrigger>
            );
          })}
          <TabsTrigger value={String(tabList.length)} className="min-h-9 flex-none gap-2 rounded-none border-0 border-b-2 border-transparent bg-transparent px-3 py-1 text-xs font-medium text-muted-foreground shadow-none after:hidden hover:text-foreground data-[state=active]:border-primary data-[state=active]:bg-primary/10 data-[state=active]:text-primary data-[state=active]:shadow-none">
            {t("common.metadata")}
          </TabsTrigger>
        </TabsList>
        {tabList.map((tab, i) => {
          const visibleFields = tab.sections.length === 1 ? tab.sections[0].fields.filter((field) => !field.hidden && !["Section Break", "Column Break", "Tab Break", "Fold", "Page Break"].includes(field.fieldtype)) : [];
          const fillTable = !stepper && !tab.description && visibleFields.length === 1 && visibleFields[0].fieldtype === "Table";
          return <TabsContent key={tab.id} value={String(i)} className={`m-0 min-h-0 border-s border-border/60 p-0 ${fillTable ? "flex-col overflow-hidden data-[state=active]:flex" : "overflow-y-auto overscroll-contain"}`}>
            {tab.description && (
              <p className="mb-3 text-xs text-muted-foreground">
                {tab.description}
              </p>
            )}
            {stepper ? renderStepper() : tab.sections.map((s, si) =>
              renderSectionCard(
                s,
                `${tab.id}-s${si}`,
                si,
                tab.sections.length,
                fillTable,
                tab.sectionTab && tab.sections.length === 1,
              ),
            )}
          </TabsContent>;
        })}
        <TabsContent value={String(tabList.length)} className="m-0 min-h-0 overflow-y-auto overscroll-contain border-s border-border/60 p-0">
          {renderMetadata()}
        </TabsContent>
      </Tabs>
    );
  };

  const renderStepper = () => {
    if (!steps.length) return null;
    const step = steps[activeStep];

    const errorSteps = steps.map((s, i) =>
      sectionFieldNames(s.sections).some((n) => errors[n]) ? i : -1,
    ).filter((i) => i >= 0);

    return (
      <div className="rounded-none border border-border/70 bg-card shadow-soft">
        <FormStepper
          steps={steps}
          current={activeStep}
          maxReached={maxReached}
          errorSteps={errorSteps}
          onSelect={handleStepSelect}
        />
        <div className="bg-primary/[0.03] px-3 pt-4 pb-2 sm:px-4">
          <div className="mb-1 text-sm font-semibold">{step.label || t("common.step", { n: activeStep + 1 })}</div>
          <div className="mb-3 text-xs text-muted-foreground">{step.description || t("common.stepOf", { current: activeStep + 1, total: steps.length })}</div>
          {step.sections.map((section, index) => renderSectionCard(section, `${step.id}-s${index}`, index, step.sections.length))}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border/60 bg-card px-3 py-2.5 sm:px-4">
          <button
            type="button"
            onClick={handleBack}
            disabled={activeStep === 0}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-40"
          >
            <ArrowLeft className="size-3.5 rtl:rotate-180" />
            {t("common.back")}
          </button>
          <span className="text-xs tabular-nums text-muted-foreground">
            {t("common.stepOf", {
              current: activeStep + 1,
              total: steps.length,
            })}
          </span>
          <button
            type="button"
            onClick={handleNext}
            disabled={activeStep >= steps.length - 1}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-sm font-medium text-primary-foreground shadow-[var(--btn-primary-shadow)] transition-all hover:bg-primary/90 hover:shadow-none disabled:pointer-events-none disabled:opacity-40"
          >
            {t("common.next")}
            <ArrowRight className="size-3.5 rtl:rotate-180" />
          </button>
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-16 text-muted-foreground">
        <Spinner className="size-6 text-primary" />
        <div className="text-sm">{t("common.loadingForm")}</div>
      </div>
    );
  }

  // Load failed: never render a blank body. Mirrors ListLayout's error panel
  // (ListLayout.jsx:123-133) so lists and forms fail the same way.
  if (loadError) {
    return (
      <div
        role="alert"
        className="mx-auto flex max-w-md flex-col items-center gap-3 p-6 text-center"
      >
        <p className="text-sm font-medium text-destructive">
          {loadError.message || t("common.failedToLoad", { name: decodedDoctype })}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setReloadTick((tick) => tick + 1)}
        >
          {t("common.retry")}
        </Button>
      </div>
    );
  }

  let body = null;
  if (compactStockReview) {
    const allFields = tabsTree.flatMap((tab) => tab.sections.flatMap((section) => section.fields));
    const names = ["naming_series", "stock_entry_type", "company", "posting_date", "posting_time", "set_posting_time", "from_warehouse", "to_warehouse", "project", ...(doc.purpose === "Manufacture" || doc.stock_entry_type === "Manufacture" ? ["work_order", "bom_no", "fg_completed_qty"] : [])];
    const basics = names.flatMap((name) => allFields.filter((field) => field.fieldname === name && !field.hidden));
    const additionalRequired = allFields.filter((field) => field.reqd && !field.hidden && field.fieldname !== "items" && !names.includes(field.fieldname));
    const itemFields = allFields.filter((field) => field.fieldname === "items");
    const remarks = allFields.filter((field) => field.fieldname === "remarks" && !field.hidden && !additionalRequired.includes(field));
    body = <StockEntryReviewLayout doc={doc} setup={renderSectionFields([...basics, ...additionalRequired], false, true)} items={renderSectionFields(itemFields, false, true)} additional={remarks.length ? <section className="rounded-none bg-card p-4 ring-1 ring-foreground/10">{renderSectionFields(remarks, false, true)}</section> : null} onFullForm={() => setShowFullStockEntry(true)} />;
  } else if (decodedDoctype === "BOM") {
    body = <BomForm tabs={tabsTree} renderSection={renderSectionCard} actions={embeddedActions} embedded={isEmbedded} t={t} doc={doc} errors={errors} reviewOpen={showBomReview} onReviewClose={() => setShowBomReview(false)} onReviewSave={() => handleSave(null, true)} onFieldChange={handleFieldChange} readOnly={isReadOnly} saving={saving} />;
  } else if (isWorkOrderForm) {
    body = <WorkOrderForm tabs={tabsTree} doc={doc} errors={errors} renderSection={renderSectionCard} renderMetadata={renderMetadata} actions={embeddedActions} embedded={isEmbedded} header={embedded?.header} childMeta={childMeta} t={t} reviewAction={planningReviewAction} onReviewClose={() => setPlanningReviewAction(null)} onReviewConfirm={() => handleSave(null, false, Boolean(planningReviewAction?.submitAfterSave), true)} saving={saving} />;
  } else if (isEmbedded && isProjectPlan) {
    body = <ProductionPlanForm tabs={tabsTree} doc={doc} errors={errors} renderSection={renderSectionCard} renderMetadata={renderMetadata} actions={embeddedActions} header={embedded.header} onNext={embedded.onNext} dirty={dirty} saving={saving} t={t} initialDialog={embedded.initialPlanDialog} restrictCreationOptions={isNew && Boolean(embedded.saveDraft)} reviewAction={planningReviewAction} onReviewClose={() => setPlanningReviewAction(null)} onReviewConfirm={() => handleSave(null, false, Boolean(planningReviewAction?.submitAfterSave), true)} />;
  } else if (compactPlanningForm) {
    body = <PlanningDocumentForm
      reviewing={reviewResources} saving={saving} onFieldChange={handleFieldChange}
      onCancel={() => setReviewResources(false)}
      onSave={() => {
        setReviewResources(false);
        handleSave(null, false, false, true);
      }} dialog={resourceDialog} setDialog={setResourceDialog} schedule={planningSchedule} tabs={tabsTree} doc={doc} dirty={dirty} errors={errors} renderSection={renderSectionCard} t={t} />;
  } else if (planningAccess) {
    body = tabsTree.flatMap((tab) => tab.sections).map((section, i) =>
      renderSectionCard({ ...section, label: t("operationPlanning.details", { name: decodedDoctype }) }, `planning-${i}`, i, 1),
    );
  } else if (layoutMode === "stepper") {
    body = renderTabsTree([{ id: "form-steps", label: t("common.details"), sections: [] }], true);
  } else {
    body = renderTabsTree(tabsTree);
  }

  return (
    <>
      <ConfirmDialog
        open={confirmDelete}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          handleDelete(doc.name);
        }}
        title={t("common.deleteConfirmTitle")}
        message={t("common.deleteConfirm", { name: decodedDoctype })}
        loading={saving}
      />

      <ConfirmDialog
        open={confirmClose}
        onCancel={() => setConfirmClose(false)}
        onConfirm={closeForm}
        title={t("common.unsavedChangesTitle")}
        message={t("common.unsavedChangesClose")}
        confirmLabel={t("common.discardChanges")}
        variant="destructive"
        icon={false}
      />

      <AttachDialog
        show={!isNew && showAttachments}
        doctype={decodedDoctype}
        docname={decodedName}
        readOnly={isReadOnly}
        onClose={() => { setShowAttachments(false); setCuttingSavePending(false); }}
        onSubmit={cuttingSavePending ? async () => {
          try {
            const files = await fetchAttachments(decodedDoctype, decodedName);
            if (!files.length) { toast.error(t("production.cuttingAttachmentRequired")); return; }
            setShowAttachments(false);
            setCuttingSavePending(false);
            await handleSave();
          } catch (error) { toast.error(error.message || t("common.saveFailed")); }
        } : undefined}
        confirmLabel={t("common.save")}
      />
      <CuttingPlanAttachmentDialog show={showCuttingSave} onClose={() => setShowCuttingSave(false)} onSave={handleSave} saving={saving} />

      <div className={embedded ? "mx-auto flex h-[min(65dvh,46rem)] min-h-0 w-full max-w-[1600px] flex-col overflow-hidden" : hasCompactTabs ? "mx-auto flex h-full min-h-0 w-full max-w-[1600px] flex-col overflow-hidden" : isBomForm || compactPlanningForm ? "mx-auto w-full max-w-[1600px] pt-4" : compactStockReview ? "mx-auto w-full max-w-[1600px]" : "mx-auto w-full max-w-[1100px]"}>
      <FormErrorSummary summary={summary} fieldErrors={errors} className={hasCompactTabs ? "mx-3 mb-4 mt-3 sm:mx-4" : "mb-4"} />

      <RequiredAttachmentDialog
        show={isNew && showAttachments}
        onClose={() => setShowAttachments(false)}
        doctype={decodedDoctype}
        value={initialAttachment}
        onChange={setInitialAttachment}
        disabled={saving}
      />

      {decodedDoctype === "BOM" && ratesLoading && <p role="status" className={`mb-3 text-sm text-muted-foreground ${hasCompactTabs ? "px-4 pt-3" : ""}`}>{t("bomCreation.fetchingRates")}</p>}
      {decodedDoctype === "BOM" && bomCurrencyPending && <p role="status" className="px-4 py-2 text-sm text-muted-foreground">{t("bomReview.loadingCurrency")}</p>}
      {decodedDoctype === "BOM" && !doc.currency && bomCurrencyResult.error && bomCurrencyResult.company === doc.company && <div role="alert" className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm text-destructive">{t("bomReview.currencyError")} <Button type="button" size="sm" variant="outline" onClick={() => { setBomCurrencyResult({ company: "", error: false }); setBomCurrencyRevision((revision) => revision + 1); }}>{t("bomReview.retry")}</Button></div>}
      {decodedDoctype === "BOM" && ratesError && <p role="alert" className={`mb-3 text-sm text-destructive ${hasCompactTabs ? "px-4 pt-3" : ""}`}>{ratesError}</p>}
      {body}
      {decodedDoctype === "Cutting Plan" && !isNew && doc?.name && <div className={hasCompactTabs ? "max-h-[40vh] shrink-0 overflow-y-auto px-3" : ""}>
        <CuttingSourceRequest plan={doc} dirty={dirty} />
        <CuttingWorkSession plan={doc} dirty={dirty} />
      </div>}

    </div>
    </>
  );
}
