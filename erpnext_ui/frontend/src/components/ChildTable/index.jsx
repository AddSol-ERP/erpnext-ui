import { useOperationDays } from "../../pages/Production/projects/useOperationDays";
import DirectOperations from "../../pages/Production/projects/DirectOperations";
import { reorderWorkOrder, workOrderSteps } from "../../pages/Production/projects/operationSequence";
import { useMasterNames } from "@/pages/Production/useProjectNames";
import { createPortal } from "react-dom";
import { AttachmentsPanel } from "../Attachments";
import AppModal from "../AppModal";
import { FormField } from "../FormField";
import UomPricingEstimate from "../UomPricingEstimate";
import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "../../context/ToastContext";
import { Eye, Pencil, Plus, Trash2 } from "lucide-react";
import FieldRenderer from "./FieldRenderer";
import { bomDisplayPrecision, bomMoneyInputValue, formatBomNumber, isBomMoneyField } from "./bomPrecision";
import FormSelect from "../FormSelect";
import OperationApprovals from "./OperationApprovals";
import { get } from "../../services/api";
import { cancelRowDraft } from "./cancelRowDraft";
import { splitMaterialEditorFields } from "./materialEditorFields";
import InlineVendorFiles from "./InlineVendorFiles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Pagination from "../Pagination";
import { applyWorkOrderItemDefaults, workOrderItemAmount, workOrderMaterials } from "./workOrderMaterials";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function BomMoneyInput({ value, onChange, ...props }) {
  const [focused, setFocused] = useState(false);
  return <Input {...props} type="number" step="any" value={bomMoneyInputValue(value, focused)} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onChange={(event) => onChange(event.target.value)} />;
}

export default function ChildTable({
  // No "Items" default here: a default parameter runs before the component
  // body, so it cannot call useTranslation. Resolved below instead.
  title: titleProp,
  headerTarget,
  columns = [],
  value = [],
  onChange,
  validateChange,
  disabled = false,
  pricingSide,
  compactFields,
  bomAttachments = false,
  bomName,
  scheduleAttachments = false,
  scheduleName,
  workOrderAttachments = false,
  workOrderAttachmentsEnabled = false,
  workOrderName,
  totalField,
  calculateBasePriceAmount = false,
  currency,
  fillHeight = false,
  parentScroll = false,
  singleScrollOperationEditor = false,
  operationSchedule,
  simplifiedMaterialEditor = false,
  inlineBomFields = false,
  precisionDoctype,
  routingOperationEditor = false,
  attachmentDoctype,
  attachmentDocname,
  approvalOperations,
  operationRules,
  onApplyPlannedRule,
  onOperationRulesChange,
  approvalChoiceOverride = false,
  dateRangeFields,
  allowRowCancel = false,
  resourceFields,
  inlineVendorFiles = false,
  responsiveCards = false,
  workOrderMaterialRows = false,
  company,
  defaultSourceWarehouse,
}) {
  const { t } = useTranslation();
  const title = titleProp ?? t("common.items");
  const toast = useToast();
  const [data, setData] = useState(value || []);
  const [editingRow, setEditingRow] = useState(null);
  const dataRef = useRef(value || []);
  const rowSnapshot = useRef(null);
  const rowEditVersion = useRef(0);
  const rowStructureVersion = useRef(0);
  const [attachmentRow, setAttachmentRow] = useState(null);
  const [materialQuery, setMaterialQuery] = useState("");
  const [materialPage, setMaterialPage] = useState(1);
  const [scheduleState, setScheduleState] = useState({ key: "", plan: null, heads: {}, error: "" });
  const [planAttachmentState, setPlanAttachmentState] = useState({ name: "", plan: 0, items: {} });
  const [planAttachmentScope, setPlanAttachmentScope] = useState(null);
  const orderName = operationSchedule?.salesOrder;
  const orderLine = operationSchedule?.salesOrderItem;
  const planName = operationSchedule?.name || "";
  const unresolvedOperations = JSON.stringify([...new Set((value || []).filter((row) => !row.custom_operation_head && row.operation).map((row) => row.operation))].sort());
  const scheduleKey = `${orderName || ""}:${orderLine || ""}:${planName}:${unresolvedOperations}`;
  useEffect(() => {
    if (!singleScrollOperationEditor || !orderName || !orderLine) return;
    let active = true;
    const missing = JSON.parse(unresolvedOperations);
    Promise.all([
      get("method/erpnext_ui.operation_planning.get_sales_line_schedules", { sales_order: orderName, sales_order_item: orderLine }),
      missing.length ? get("resource/Operation", { fields: JSON.stringify(["name", "custom_operation_head"]), filters: JSON.stringify([["name", "in", missing]]), limit_page_length: missing.length }) : Promise.resolve({ data: [] }),
    ]).then(([result, masters]) => {
      if (!active) return;
      const plans = result.message || [];
      setScheduleState({ key: scheduleKey, plan: planName ? plans.find((plan) => plan.name === planName) : plans.length === 1 ? plans[0] : null,
        heads: Object.fromEntries((masters.data || []).map((row) => [row.name, row.custom_operation_head])), ambiguous: !planName && plans.length > 1, missingPlan: !!planName && !plans.some((plan) => plan.name === planName), error: "" });
    }).catch((error) => { if (active) setScheduleState({ key: scheduleKey, plan: null, heads: {}, error: error.message }); });
    return () => { active = false; };
  }, [singleScrollOperationEditor, orderName, orderLine, planName, unresolvedOperations, scheduleKey]);
  const resolvedPlanName = scheduleState.key === scheduleKey ? scheduleState.plan?.name : undefined;
  useEffect(() => {
    if (!resolvedPlanName) return;
    let active = true;
    get("method/erpnext_ui.ui_documents.get_schedule_attachment_counts", { docname: resolvedPlanName })
      .then((response) => { if (active) setPlanAttachmentState({ name: resolvedPlanName, ...(response.message || { plan: 0, items: {} }) }); })
      .catch(() => { if (active) setPlanAttachmentState({ name: resolvedPlanName, plan: 0, items: {} }); });
    return () => { active = false; };
  }, [resolvedPlanName]);
  const planAttachmentCounts = planAttachmentState.name === resolvedPlanName ? planAttachmentState : { plan: 0, items: {} };
  const rowAttachments = bomAttachments || scheduleAttachments || workOrderAttachments || Object.keys(planAttachmentCounts.items || {}).length > 0;
  const [precisionState, setPrecisionState] = useState({ key: "", values: null, error: false });
  const [bomItemPricing, setBomItemPricing] = useState(null);
  const precisionSupported = ["BOM Item", "BOM Operation", "BOM Scrap Item", "BOM Explosion Item"].includes(precisionDoctype);
  const compactBomOperations = precisionDoctype === "BOM Operation" || singleScrollOperationEditor;
  const precisionKey = `${precisionDoctype || ""}|${currency || ""}`;
  const precision = precisionState.key === precisionKey ? precisionState.values : null;
  const editingBomItem = precisionDoctype === "BOM Item" && editingRow != null ? data[editingRow]?.item_code : null;
  useEffect(() => {
    if (!editingBomItem) return undefined;
    let active = true;
    get("method/erpnext_ui.api.get_item_pricing", { item_code: editingBomItem, side: "buying" })
      .then((response) => { if (active) setBomItemPricing({ item: editingBomItem, state: response.message }); })
      .catch(() => { if (active) setBomItemPricing({ item: editingBomItem, error: true }); });
    return () => { active = false; };
  }, [editingBomItem]);
  useEffect(() => {
    let active = true;
    if (precisionSupported) get("method/erpnext_ui.api.get_bom_table_precision", { doctype: precisionDoctype, currency: currency || "" })
      .then((response) => { if (active) setPrecisionState({ key: precisionKey, values: response.message || {}, error: false }); })
      .catch(() => { if (active) setPrecisionState({ key: precisionKey, values: null, error: true }); });
    return () => { active = false; };
  }, [precisionSupported, precisionDoctype, currency, precisionKey]);
  const visibleColumns = Array.isArray(compactFields) ? columns.filter((column) => compactFields.includes(column.field)) : columns;
  const materialPageSize = 8;
  const materialView = workOrderMaterials(data, materialQuery, materialPage, materialPageSize);
  const materialRows = materialView.matches;
  const materialTotalPages = materialView.totalPages;
  const activeMaterialPage = materialView.activePage;
  const displayedRows = workOrderMaterialRows ? materialView.rows : data.map((row, rowIndex) => ({ row, rowIndex }));
  const rowActionLabel = t(disabled ? "common.view" : "common.edit");
  const bomOperationApprovals = precisionDoctype === "BOM Operation" && Boolean(onOperationRulesChange);
  const renderBomOperationApprovals = (row, rowIndex) => <OperationApprovals compact operation={row} operations={data} rules={operationRules || []} onChange={onOperationRulesChange} onChoiceChange={!disabled ? () => handleChange(rowIndex, "custom_approval_override", 1) : undefined} disabled={disabled} />;
  const RowActionIcon = disabled ? Eye : Pencil;
  const totalColumnIndex = visibleColumns.findIndex((column) => column.field === totalField);
  const cellValue = (row, field) => inlineBomFields && field === "custom_purchase_amount" && row.qty !== "" && row.custom_purchase_rate !== "" && row.qty != null && row.custom_purchase_rate != null
    ? Number(row.qty) * Number(row.custom_purchase_rate)
    : row[field];
  const total = totalField ? data.reduce((sum, row) => {
    const value = Number(cellValue(row, totalField));
    return Number.isFinite(value) ? sum + value : sum;
  }, 0) : null;
  const operationTimes = compactBomOperations || routingOperationEditor;
  const duration = useOperationDays(operationTimes ? data : []);
  // A table has one unit header. Keep minutes for a mixed table until every
  // station resolves, so a value is never shown under the wrong unit.
  const tableDays = operationTimes && data.every(row => duration(row));
  const timeInDays = (column, row) => operationTimes && column.field === "time_in_mins"
    && (singleScrollOperationEditor || tableDays) && duration(row);
  const employees = useMasterNames(resourceFields ? data.map((r) => r.employee) : [], "Employee", "employee_name");
  const teams = useMasterNames(resourceFields ? data.map((r) => r.outsourced_team) : [], "Outsourced Team", "team_name");
  const displayValue = (row, column) => {
    const value = cellValue(row, column.field);
    if (timeInDays(column, row)) return duration(row).days;
    if (resourceFields && column.field === "employee" && employees[value]) return employees[value];
    if (resourceFields && column.field === "outsourced_team" && teams[value]) return teams[value];
    if (column.type === "checkbox") return t(Number(value) === 1 ? "common.yes" : "common.no");
    if (value == null || value === "") return "—";
    if (precisionSupported && ["Currency", "Float"].includes(column.fieldtype)) {
      const places = bomDisplayPrecision(column.field, column.fieldtype, precision?.[column.field]);
      if (places == null) return "—";
      return formatBomNumber(value, places);
    }
    return String(value);
  };

  useEffect(() => {
    // Mirror the controlled `value` prop into local editing state —
    // the component keeps its own copy so cell edits batch cleanly.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setData(value || []);
    dataRef.current = value || [];
  }, [value]);

  const update = (newData) => {
    if (validateChange && !validateChange(newData)) return;
    dataRef.current = newData;
    setData(newData);
    onChange && onChange(newData);
  };

  const handleChange = async (rowIndex, field, val) => {
    const updated = [...data];
    updated[rowIndex] = { ...updated[rowIndex] };
    updated[rowIndex][field] = val;
    // ERPNext WorkOrder.calculate_time scales non-fixed BOM and Routing times
    // by quantity. An estimate entered in days covers the entire operation.
    if ((precisionDoctype === "BOM Operation" || routingOperationEditor) && field === "time_in_mins") {
      updated[rowIndex].fixed_time = 1;
    }
    if (resourceFields && ["resource_type", "outsourced_team"].includes(field)) {
      const isType = field === "resource_type";
      if (isType) {
        Object.assign(updated[rowIndex], { resource_source: "", employee: "", workstation: "", outsourced_team: "" });
      }
      update(updated);
      if (!val) return;
      const version = rowEditVersion.current;
      const doctype = isType ? "Resource Type" : "Outsourced Team";
      try {
        const { data: linked } = await get(`resource/${doctype}/${encodeURIComponent(val)}`);
        const row = dataRef.current[rowIndex];
        if (version !== rowEditVersion.current || row?.[field] !== val) return;
        if (!Number(linked.is_active)) throw new Error(t("operationPlanning.inactiveResource"));
        const latest = [...dataRef.current];
        latest[rowIndex] = {
          ...row,
          resource_source: isType ? linked.resource_source : row.resource_source,
          capacity_unit: row.capacity_unit || (isType ? linked.default_capacity_unit : linked.capacity_unit) || "",
          planned_capacity: isType ? row.planned_capacity : row.planned_capacity || linked.default_capacity || "",
        };
        update(latest);
      } catch (error) {
        if (version === rowEditVersion.current && dataRef.current[rowIndex]?.[field] === val) {
          const latest = [...dataRef.current];
          latest[rowIndex] = { ...latest[rowIndex], [field]: "" };
          update(latest);
          toast.error(error.message);
        }
      }
      return;
    }
    if (allowRowCancel && field === "piece_type" && val === "Offcut") {
      updated[rowIndex].job_card = "";
      updated[rowIndex].work_order = "";
      updated[rowIndex].project = "";
    }
    if (field === "operation_row" && approvalOperations) {
      const operation = approvalOperations.find((item) => item.name === val);
      if (operation) updated[rowIndex].operation = operation.operation;
    }

    // ===== Auto-calculate amount = qty × rate =====
    const colFields = columns.map((c) => c.field);
    if (workOrderMaterialRows && ["required_qty", "rate"].includes(field)) {
      updated[rowIndex].amount = workOrderItemAmount(updated[rowIndex]);
    }
    if (
      colFields.includes("amount") &&
      (field === "qty" || field === "rate")
    ) {
      const qty = parseFloat(updated[rowIndex].qty) || 0;
      const rate = parseFloat(updated[rowIndex].rate) || 0;
      updated[rowIndex].amount = qty * rate;
    }

    if (calculateBasePriceAmount && colFields.includes("amount") && ["qty", "base_price"].includes(field)) {
      const qty = parseFloat(updated[rowIndex].qty) || 0;
      const basePrice = parseFloat(updated[rowIndex].base_price) || 0;
      updated[rowIndex].amount = qty * basePrice;
    }

    // ===== fetch_from auto-population in child rows =====
    const changedCol = columns.find((c) => c.field === field);
    if (workOrderMaterialRows && field === "item_code") {
      Object.assign(updated[rowIndex], { item_name: "", description: "", stock_uom: "", rate: 0, amount: 0, allow_alternative_item: 0, include_item_in_manufacturing: 0 });
      if (val && !(Number(updated[rowIndex].required_qty) > 0)) updated[rowIndex].required_qty = 1;
      const initial = { ...updated[rowIndex] };
      update(updated);
      if (!val) return;
      const version = rowStructureVersion.current;
      try {
        const response = await get("method/erpnext_ui.manufacturing.work_order_item_defaults", { item_code: val, company: company || "" });
        if (version !== rowStructureVersion.current || dataRef.current[rowIndex]?.item_code !== val) return;
        const latest = [...dataRef.current];
        latest[rowIndex] = applyWorkOrderItemDefaults(latest[rowIndex], initial, response.message || {}, defaultSourceWarehouse);
        update(latest);
      } catch (error) {
        if (version === rowStructureVersion.current && dataRef.current[rowIndex]?.item_code === val) toast.error(error.message || t("common.failedToLoad", { name: "Item" }));
      }
      return;
    }
    if (precisionDoctype === "BOM Item" && field === "uom" && updated[rowIndex].item_code && val) {
      const item = updated[rowIndex].item_code;
      updated[rowIndex].conversion_factor = 0;
      update(updated);
      const version = rowStructureVersion.current;
      try {
        const response = await get("method/erpnext.stock.get_item_details.get_conversion_factor", { item_code: item, uom: val });
        if (version !== rowStructureVersion.current || dataRef.current[rowIndex]?.item_code !== item || dataRef.current[rowIndex]?.uom !== val) return;
        const factor = Number(response.message?.conversion_factor);
        if (!(factor > 0)) throw new Error(t("bomCreation.uomConversionMissing"));
        const latest = [...dataRef.current];
        latest[rowIndex] = { ...latest[rowIndex], conversion_factor: factor };
        update(latest);
      } catch (error) { toast.error(error.message || t("bomCreation.uomConversionMissing")); }
      return;
    }
    if (precisionDoctype === "BOM Item" && field === "item_code") {
      Object.assign(updated[rowIndex], { item_name: "", description: "", uom: "", stock_uom: "", conversion_factor: 1, rate: 0, amount: 0, custom_pricing_uom: "", custom_rate_per_pricing_uom: 0, custom_chargeable_qty: "" });
      if (!updated[rowIndex].qty || Number(updated[rowIndex].qty) <= 0) updated[rowIndex].qty = 1;
      update(updated);
      if (!val) return;
      const version = rowStructureVersion.current;
      try {
        const response = await get(`resource/Item/${encodeURIComponent(val)}`);
        if (version !== rowStructureVersion.current || dataRef.current[rowIndex]?.item_code !== val) return;
        const latest = [...dataRef.current];
        latest[rowIndex] = { ...latest[rowIndex], item_name: response.data?.item_name || val, description: response.data?.description || "", stock_uom: response.data?.stock_uom || "", uom: dataRef.current[rowIndex].uom || response.data?.stock_uom || "" };
        update(latest);
      } catch (error) { toast.error(error.message || t("common.failedToLoad", { name: "Item" })); }
      return;
    }
    if (changedCol?.type === "link" && changedCol.options) {
      const dependentCols = columns.filter((column) => column.fetchFrom?.startsWith(field + "."));
      // A planner may already have selected a station before choosing the operation.
      const defaultStation = operationTimes && field === "operation" && val &&
        !updated[rowIndex].workstation && columns.some(col => col.field === "workstation" && !col.readOnly);
      if (defaultStation && !dependentCols.some(col => col.field === "workstation")) {
        dependentCols.push({ field: "workstation", fetchFrom: "operation.workstation" });
      }
      if (dependentCols.length) {
        dependentCols.forEach((column) => { updated[rowIndex][column.field] = ""; });
        update(updated);
        if (!val) return;
        const version = rowEditVersion.current;
        const structureVersion = rowStructureVersion.current;
        try {
          const response = await get(`resource/${changedCol.options}/${encodeURIComponent(val)}`);
          if (version !== rowEditVersion.current || structureVersion !== rowStructureVersion.current || dataRef.current[rowIndex]?.[field] !== val) return;
          const latest = [...dataRef.current];
          latest[rowIndex] = { ...latest[rowIndex] };
          dependentCols.forEach((column) => {
            if (defaultStation && column.field === "workstation" && latest[rowIndex].workstation) return;
            const sourceKey = column.fetchFrom.split(".").slice(1).join(".");
            latest[rowIndex][column.field] = response.data?.[sourceKey] ?? "";
          });
          update(latest);
        } catch (error) { console.warn("Child row fetch_from failed:", error); }
        return;
      }
    }
    update(updated);
  };

  const addRow = () => {
    if (disabled) return;
    const newRow = {};
    columns.forEach((col) => {
      newRow[col.field] = col.default || "";
    });
    if (singleScrollOperationEditor && columns.some(col => col.field === "sequence_id" && !col.readOnly)) {
      newRow.sequence_id = Math.max(0, ...data.map((row, index) => Number(row.sequence_id) || index + 1)) + 1;
    }
    update([...data, newRow]);
    if (workOrderMaterialRows) { setMaterialQuery(""); setMaterialPage(Math.ceil((data.length + 1) / materialPageSize)); }
    rowEditVersion.current += 1;
    rowSnapshot.current = { isNew: true, rules: onOperationRulesChange ? (operationRules || []).map((rule) => ({ ...rule })) : null };
    setEditingRow(data.length);
  };

  const editRow = (index) => {
    rowEditVersion.current += 1;
    rowSnapshot.current = { isNew: false, value: { ...data[index] }, rules: onOperationRulesChange ? (operationRules || []).map((rule) => ({ ...rule })) : null };
    setEditingRow(index);
  };

  const cancelRowEditor = () => {
    rowEditVersion.current += 1;
    rowStructureVersion.current += 1;
    if (!disabled) update(cancelRowDraft(dataRef.current, editingRow, rowSnapshot.current));
    if (!disabled && onOperationRulesChange && rowSnapshot.current?.rules) onOperationRulesChange(rowSnapshot.current.rules);
    rowSnapshot.current = null;
    setEditingRow(null);
  };

  const deleteRow = (index) => {
    if (disabled) return;
    rowStructureVersion.current += 1;
    if (onOperationRulesChange) {
      const removed = data[index];
      onOperationRulesChange((operationRules || []).flatMap((rule) => {
        if (rule.operation_row && rule.operation_row === removed.name) return [];
        if (!rule.operation_row && Number(rule.operation_row_index) === index + 1) return [];
        if (!rule.operation_row && Number(rule.operation_row_index) > index + 1) {
          return [{ ...rule, operation_row_index: Number(rule.operation_row_index) - 1 }];
        }
        return [rule];
      }));
    }
    update(data.filter((_, i) => i !== index));
  };

  const closeRowEditor = () => {
    if (disabled) { rowSnapshot.current = null; setEditingRow(null); return; }
    const row = data[editingRow];
    const missingRequired = columns.find(
      (column) => column.required && (row?.[column.field] == null || row[column.field] === ""),
    );
    if (!disabled && missingRequired) {
      toast.error(t("common.fieldRequired", { field: missingRequired.label || missingRequired.field }));
      return;
    }
    const resourceField = resourceFields?.[row?.resource_source];
    if (!disabled && resourceFields && (!resourceField || !row[resourceField])) {
      toast.error(t("operationPlanning.selectResource"));
      return;
    }
    if (
      !disabled && dateRangeFields &&
      row?.[dateRangeFields.start] &&
      row?.[dateRangeFields.end] &&
      row[dateRangeFields.end] < row[dateRangeFields.start]
    ) {
      toast.error(t(dateRangeFields.errorKey, { row: editingRow + 1 }));
      return;
    }
    rowEditVersion.current += 1;
    rowSnapshot.current = null;
    setEditingRow(null);
  };

  const emptyMessage = (
    <div className="py-4 text-center text-sm text-muted-foreground">
      {t("common.noData")}
    </div>
  );
  const headClass = "h-9 px-3 text-start align-middle text-[11px] font-semibold tracking-wider whitespace-nowrap uppercase text-muted-foreground";
  const columnWidth = (column) => column.field === "item_name" ? "min-w-[24rem]" : column.type === "link" && column.options === "Item" ? "min-w-[14rem]" : "";
  const operationHead = (row) => row?.custom_operation_head || scheduleState.heads[row?.operation];
  const planForRow = (row) => {
    if (!singleScrollOperationEditor || scheduleState.key !== scheduleKey || !scheduleState.plan) return null;
    const head = operationHead(row);
    if (!head || data.filter((item) => operationHead(item) === head).length !== 1) return null;
    return scheduleState.plan.items.find((item) => item.operation_head === head) || null;
  };
  const dateDelta = (actual, expected) => {
    const current = String(actual || "").slice(0, 10);
    if (!current || !expected) return null;
    const delta = (Date.parse(`${current}T00:00:00Z`) - Date.parse(`${expected}T00:00:00Z`)) / 86400000;
    return Number.isFinite(delta) ? delta : null;
  };
  const renderDateVariance = (row, field) => {
    if (!["custom_preferred_start", "custom_preferred_end"].includes(field)) return null;
    const plan = planForRow(row);
    if (!plan) return null;
    const expected = field === "custom_preferred_start" ? plan.start_date : plan.end_date;
    const delta = dateDelta(row[field], expected);
    if (delta == null || delta === 0) return null;
    return <p className="mt-1 whitespace-normal text-xs text-warning">{t("manufacturing.operationDateDifference", { defaultValue: "Plan: {date} · Difference: {days} days", date: expected, days: delta > 0 ? `+${delta}` : delta })}</p>;
  };
  const renderOperationComparison = (row, includeAction = false) => {
    if (!singleScrollOperationEditor || scheduleState.key !== scheduleKey || !scheduleState.plan) return null;
    const head = operationHead(row);
    const matches = head ? data.filter((item) => operationHead(item) === head) : [];
    if (matches.length > 1 && scheduleState.plan.items.some((item) => item.operation_head === head)) return <p role="alert" className="mt-1 whitespace-normal text-xs text-warning">{t("operationPlanning.ambiguousOperations")}</p>;
    const plan = planForRow(row);
    if (!plan) return <p className="mt-1 whitespace-normal text-xs text-muted-foreground">{t("operationPlanning.unplannedOperation", { operation: row.operation })}</p>;
    const actualRules = (operationRules || []).filter((rule) => rule.operation_row === row.name);
    const differences = [["Before Start", plan.before_start_template || ""], ["After Work", plan.after_work_template || ""]].filter(([point, value]) => {
      const actual = actualRules.filter((rule) => rule.approval_point === point).map((rule) => rule.approval_template || "");
      return JSON.stringify(actual.sort()) !== JSON.stringify(value ? [value] : []);
    });
    const plannedRules = [plan.before_start_template, plan.after_work_template, plan.approval_template].filter(Boolean).sort();
    const conflict = !!row.custom_approval_stage || JSON.stringify(actualRules.map((rule) => rule.approval_template || "").sort()) !== JSON.stringify(plannedRules);
    if (!conflict) return null;
    return <div className="mt-1 space-y-1 whitespace-normal text-xs text-warning"><p>{t("operationPlanning.ruleConflict")} · {t("manufacturing.holdPoint", { defaultValue: "Hold Point" })}: {plannedRules.join(", ") || "—"}</p>{includeAction && row.name && onApplyPlannedRule && !disabled && differences.map(([point, value]) => <Button key={point} type="button" variant="outline" size="sm" onClick={() => onApplyPlannedRule(row.name, { point, value }, row.operation)}>{t("operationPlanning.usePlannedRule")} · {point}</Button>)}</div>;
  };
  const renderCell = (row, col, rowIndex, mobile = false) => (
    inlineBomFields && !disabled && !col.readOnly && timeInDays(col, row) ? (
      <Input type="number" min="0" step="any" className="h-8 w-full px-2 text-end tabular-nums"
        aria-label={operationLabel(col, row)} value={duration(row).days}
        onChange={event => handleChange(rowIndex, col.field,
          event.target.value === "" ? "" : Number(event.target.value) * duration(row).minutes)} />
    ) :
    inlineBomFields && !disabled && !col.readOnly && col.type === "number" && ["qty", "stock_qty", "rate", "custom_purchase_rate", "hour_rate", "time_in_mins"].includes(col.field) && !(col.field === "rate" && row.is_stock_item != null && Number(row.is_stock_item) === 1) ? (
      precisionSupported && isBomMoneyField(col.field, col.fieldtype) ? <BomMoneyInput className={`${mobile ? "w-full" : "w-24"} h-7 px-2 text-end text-xs tabular-nums`} value={row[col.field] ?? ""} aria-label={`${col.label} · ${t("common.row", { n: rowIndex + 1 })}`} onChange={(value) => handleChange(rowIndex, col.field, value)} /> : <Input type="number" step="any" className={`${mobile ? "w-full" : "w-24"} h-7 px-2 text-end text-xs tabular-nums`} value={row[col.field] ?? ""}
        aria-label={`${col.label} · ${t("common.row", { n: rowIndex + 1 })}`} onChange={(event) => handleChange(rowIndex, col.field, event.target.value)} />
    ) : col.type === "attach" && /^\/(?:private\/)?files\//.test(row[col.field] || "") ? (
      <a className={mobile ? "block break-all text-primary underline" : "block max-w-72 truncate text-primary underline"} href={row[col.field]} target="_blank" rel="noopener noreferrer">{row[col.field].split("/").pop()}</a>
    ) : <div className={mobile || (singleScrollOperationEditor && ["operation", "custom_preferred_start", "custom_preferred_end"].includes(col.field)) ? "block break-words [overflow-wrap:anywhere]" : "block max-w-72 truncate"} title={displayValue(row, col)}>{displayValue(row, col)}{renderDateVariance(row, col.field)}{col.field === "operation" && renderOperationComparison(row)}</div>
  );
  const renderActions = (rowIndex) => <div className="flex items-center justify-end gap-1">
    <Button type="button" variant="ghost" size="icon-sm" onClick={() => editRow(rowIndex)} aria-label={`${rowActionLabel} · ${t("common.row", { n: rowIndex + 1 })}`} title={rowActionLabel}><RowActionIcon /></Button>
    {!disabled && <Button type="button" variant="ghost" size="icon-sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => deleteRow(rowIndex)} aria-label={`${t("common.delete")} · ${t("common.row", { n: rowIndex + 1 })}`}><Trash2 /></Button>}
  </div>;
  const renderAttachmentActions = (row, rowIndex) => {
    const planned = planForRow(row);
    const plannedCount = planned?.name ? planAttachmentCounts.items?.[planned.name] || 0 : 0;
    return <div className="flex flex-wrap gap-1">{(bomAttachments || scheduleAttachments || workOrderAttachments) && <Button type="button" variant="outline" size="sm" onClick={() => { setEditingRow(null); setAttachmentRow(rowIndex); }}>{t("attachments.open")}</Button>}{plannedCount > 0 && <Button type="button" variant="outline" size="sm" onClick={() => setPlanAttachmentScope({ row: planned.name, label: row.operation })}>{t("manufacturing.plannedAttachments", { defaultValue: "Plan files" })} ({plannedCount})</Button>}</div>;
  };

  const editorColumns = columns.filter((column) => {
    if (column.hideInEditor) return false;
    if (singleScrollOperationEditor) return column.required || ["operation", "description", "workstation", "time_in_mins", "custom_preferred_start", "custom_preferred_end", "planned_start_time", "planned_end_time", "sequence_id"].includes(column.field);
    if (resourceFields && Object.values(resourceFields).includes(column.field)) {
      const row = data[editingRow];
      return column.field === resourceFields[row?.resource_source] || Boolean(row?.[column.field]);
    }
    if (precisionDoctype !== "BOM Item") return true;
    const basic = ["item_code", "item_name", "qty", "uom", "rate", "operation"];
    const pricing = ["custom_pricing_uom", "custom_rate_per_pricing_uom", "custom_chargeable_qty"];
    return basic.includes(column.field) || column.field === totalField || (pricing.includes(column.field) && bomItemPricing?.item === editingBomItem && bomItemPricing.state?.enabled) || column.required;
  });
  const { important: importantColumns, additional: otherColumns } = simplifiedMaterialEditor
    ? splitMaterialEditorFields(editorColumns, responsiveCards ? ["qty", "s_warehouse", "t_warehouse", "project", "custom_store_work_order", "serial_no", "batch_no"] : [])
    : { important: editorColumns, additional: [] };
  const editorFilters = (column) => {
    if (!responsiveCards) return column.filters;
    const row = data[editingRow];
    if (column.field === "custom_store_work_order") return { ...(company ? { company } : {}), ...(row.project ? { project: row.project } : {}) };
    return column.filters;
  };
  const operationLabel = (column, row) => timeInDays(column, row)
    ? t("manufacturing.estimatedDays") : column.label;
  const renderEditorColumn = (column) => {
    const estimate = operationTimes && column.field === "time_in_mins" && duration(data[editingRow]);
    if (estimate) return <FormField key={column.field} htmlFor="child-row-time_in_mins"
      label={t("manufacturing.estimatedDays")} required={column.required}>
      <Input id="child-row-time_in_mins" type="number" min="0" step="any" disabled={disabled || column.readOnly}
        value={estimate.days} onChange={event => handleChange(editingRow, column.field,
          event.target.value === "" ? "" : Number(event.target.value) * estimate.minutes)} />
    </FormField>;
    return renderStandardColumn(column);
  };
  const renderStandardColumn = (column) => column.type === "checkbox" ? <div key={column.field} className="flex min-h-8 items-center gap-2 text-sm md:min-h-7">
            <FieldRenderer displayName={resourceFields && ["employee", "outsourced_team"].includes(column.field) && data[editingRow][column.field] ? displayValue(data[editingRow], column) : undefined} id={`child-row-${column.field}`} type={column.type} value={data[editingRow][column.field]} options={column.options}
              disabled={disabled || column.readOnly} onChange={(next) => handleChange(editingRow, column.field, next)} />
            <label htmlFor={`child-row-${column.field}`}>{column.label}{column.required && !disabled && <span className="ms-1 text-destructive">*</span>}</label>
          </div> : <FormField key={column.field} htmlFor={`child-row-${column.field}`} label={column.label} required={(column.required || (resourceFields && column.field === resourceFields[data[editingRow]?.resource_source])) && !disabled} className={routingOperationEditor && ["custom_operation_percent", "custom_finance_percent"].includes(column.field) ? "sm:col-start-1" : singleScrollOperationEditor && column.field === "description" ? "xl:col-span-2" : column.type === "link" && column.options === "Item" ? "sm:col-span-2" : undefined}>
          {column.field === "operation_row" && approvalOperations ? <FormSelect value={data[editingRow][column.field] || ""} placeholder={t("production.selectOperation")} options={approvalOperations.filter((operation) => operation.name).map((operation, index) => ({ value: operation.name, label: `${index + 1}. ${operation.operation || "—"}` }))} disabled={disabled} onChange={(next) => handleChange(editingRow, column.field, next)} /> : precisionSupported && column.type === "number" && isBomMoneyField(column.field, column.fieldtype) ? <BomMoneyInput aria-label={column.label} value={precisionDoctype === "BOM Item" && column.field === totalField ? cellValue(data[editingRow], column.field) : data[editingRow][column.field]} disabled={disabled || column.readOnly || (precisionDoctype === "BOM Item" && column.field === totalField)} onChange={(next) => handleChange(editingRow, column.field, next)} /> : <FieldRenderer nameField={resourceFields ? { employee: "employee_name", outsourced_team: "team_name" }[column.field] : undefined} displayName={resourceFields && ["employee", "outsourced_team"].includes(column.field) && data[editingRow][column.field] ? displayValue(data[editingRow], column) : undefined} id={`child-row-${column.field}`} label={column.label} type={column.type} value={precisionDoctype === "BOM Item" && column.field === totalField ? cellValue(data[editingRow], column.field) : column.field === "custom_pricing_uom" && bomItemPricing?.item === editingBomItem ? (data[editingRow][column.field] || bomItemPricing.state?.pricing_uom || "") : (disabled || column.readOnly) && precisionSupported && ["Currency", "Float"].includes(column.fieldtype) && precision?.[column.field] != null && data[editingRow][column.field] != null && data[editingRow][column.field] !== "" ? Number(data[editingRow][column.field]).toFixed(precision[column.field]) : data[editingRow][column.field]} options={column.options} filters={editorFilters(column) || (column.options === "UI Operation Approval Instruction" ? { enabled: 1, ...(data[editingRow].perspective ? { perspective: data[editingRow].perspective } : {}), ...(data[editingRow].approval_point ? { approval_point: data[editingRow].approval_point } : {}) } : undefined)}
              disabled={disabled || column.readOnly || (precisionDoctype === "BOM Item" && column.field === totalField)} attachmentDoctype={attachmentDoctype} attachmentDocname={attachmentDocname} attachmentField={column.field} onChange={(next) => handleChange(editingRow, column.field, next)} />}
            {pricingSide && column.field === "custom_chargeable_qty" && <UomPricingEstimate row={data[editingRow]} side={pricingSide} readOnly={disabled || !!data[editingRow].docstatus} fixedMoneyDecimals={precisionDoctype === "BOM Item"} />}
            {renderDateVariance(data[editingRow], column.field)}
          </FormField>;

  if (inlineVendorFiles) return <InlineVendorFiles title={title} value={data} onChange={update} disabled={disabled} attachmentDoctype={attachmentDoctype} attachmentDocname={attachmentDocname} />;

  // Keep row creation and editor state here even when the section owns the heading.
  const addButton = !disabled && (
    <Button type="button" size="sm" onClick={addRow}>
      <Plus />
      {t(singleScrollOperationEditor ? "manufacturing.addOperation" : "common.addRow")}
    </Button>
  );

  return (
    <div className={`min-w-0 bg-card ${fillHeight ? "flex min-h-0 flex-1 flex-col overflow-hidden" : ""}`}>
      {headerTarget === undefined ? (
        <div className={`flex shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 py-2 ${simplifiedMaterialEditor ? "" : "sm:px-4"}`}>
          <div className="text-sm font-semibold">{title}</div>
          {addButton}
        </div>
      ) : headerTarget && createPortal(addButton, headerTarget)}

      {singleScrollOperationEditor && planAttachmentCounts.plan > 0 && <div className="px-3 pt-2"><Button type="button" variant="outline" size="sm" onClick={() => setPlanAttachmentScope({ label: scheduleState.plan.name })}>{t("manufacturing.plannedAttachments", { defaultValue: "Plan files" })} ({planAttachmentCounts.plan})</Button></div>}

      {singleScrollOperationEditor && scheduleState.key === scheduleKey && (scheduleState.error || scheduleState.ambiguous || scheduleState.missingPlan) && <p role="alert" className="px-3 py-2 text-xs text-destructive">{scheduleState.error || t(scheduleState.ambiguous ? "operationPlanning.multipleLinePlans" : "operationPlanning.noLinePlan")}</p>}
      {singleScrollOperationEditor && scheduleState.key === scheduleKey && scheduleState.plan && scheduleState.plan.items.filter((item) => !data.some((row) => operationHead(row) === item.operation_head)).map((item) => <p key={item.operation_head} role="alert" className="px-3 py-1 text-xs text-warning">{item.operation_head}: {t("operationPlanning.noMatchingOperation")}</p>)}

      {workOrderMaterialRows && data.length > 0 && <div className="px-3 py-2"><Input type="search" value={materialQuery} onChange={(event) => { setMaterialQuery(event.target.value); setMaterialPage(1); }} aria-label={t("manufacturing.searchMaterials")} placeholder={t("manufacturing.searchMaterials")} className="w-full sm:max-w-sm" /></div>}

      {singleScrollOperationEditor ? (data.length ? <div className="p-2">
        <DirectOperations rows={workOrderSteps(data, operationHead)} catalog={[]}
          onChange={steps => {
            if (disabled) return;
            const next = reorderWorkOrder(data, steps, operationRules || []);
            rowStructureVersion.current += 1;
            if (next.rules.some((rule, index) => rule !== operationRules[index])) onOperationRulesChange?.(next.rules);
            update(next.rows);
          }}
          renderDetails={(_, { orderIndex }) => <>
            {renderOperationComparison(data[orderIndex])}
            <dl className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
              {visibleColumns.filter(col => !["operation", "workstation", "time_in_mins"].includes(col.field) && data[orderIndex][col.field])
                .map(col => <div key={col.field}><dt>{col.label}</dt><dd>{renderCell(data[orderIndex], col, orderIndex, true)}</dd></div>)}
            </dl>
          </>}
          orderView={{
            movable: !disabled && columns.some(col => col.field === "sequence_id" && !col.readOnly),
            actions: ({ orderIndex }) => <div className="col-span-full row-start-3 flex min-w-0 flex-wrap items-center justify-end gap-1 lg:col-span-1 lg:col-start-3 lg:row-start-1 lg:mt-4 lg:max-w-40">
              {rowAttachments && renderAttachmentActions(data[orderIndex], orderIndex)}
              {renderActions(orderIndex)}
            </div>,
            fields: ({ orderIndex }) => visibleColumns.filter(col => ["workstation", "time_in_mins"].includes(col.field))
              .map(col => <FormField key={col.field} label={operationLabel(col, data[orderIndex])} className={col.field === "workstation" ? "col-span-2 row-start-1 min-w-0 sm:col-span-1 sm:col-start-2" : "min-w-0 sm:col-start-3 sm:row-start-1"}>
                <div className="flex min-h-8 items-center text-sm">{renderCell(data[orderIndex], col, orderIndex, true)}</div>
              </FormField>),
          }} />
      </div> : emptyMessage) : <>
      <div className={`${responsiveCards ? "" : "md:hidden "}${fillHeight ? "min-h-0 flex-1 overflow-y-auto overscroll-contain" : parentScroll || responsiveCards ? "" : "max-h-[min(28rem,55dvh)] overflow-y-auto overscroll-contain"}`} role="region" aria-label={title} tabIndex={0}>
        {data.length === 0 ? emptyMessage : displayedRows.length === 0 ? <p className="px-3 py-4 text-sm text-muted-foreground">{t("bomCreation.noMatchingProducts")}</p> : displayedRows.map(({ row, rowIndex }) => workOrderMaterialRows ? <div key={row.name || rowIndex} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 border-b border-border/60 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
          <div className="order-1 min-w-0 text-sm"><p className="break-words font-medium [overflow-wrap:anywhere]">{row.item_code || "—"}</p>{row.item_name && row.item_name !== row.item_code && <p className="break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">{row.item_name}</p>}</div>
          <dl className="order-3 col-span-2 flex min-w-0 flex-wrap gap-x-4 gap-y-2 sm:order-2 sm:col-span-1">{visibleColumns.filter((column) => !["item_code", "item_name", "stock_uom"].includes(column.field)).map((column) => <div key={column.field} className="min-w-0 max-w-full"><dt className="text-xs text-muted-foreground">{column.label}</dt><dd className="break-words text-sm tabular-nums [overflow-wrap:anywhere]">{column.field === "required_qty" ? `${row.required_qty ?? "—"} ${row.stock_uom || ""}` : renderCell(row, column, rowIndex, true)}</dd></div>)}</dl>
          <div className="order-2 shrink-0 sm:order-3">{renderActions(rowIndex)}</div>
        </div> : responsiveCards ? <div key={rowIndex} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/60 px-3 py-2 sm:flex-nowrap">
          <div className="min-w-0 flex-1 basis-40 text-sm" title={[row.item_code, row.item_name].filter(Boolean).join(" · ")}>
            <span className="break-words font-medium [overflow-wrap:anywhere]">{row.item_code || "—"}</span>{row.item_name && row.item_name !== row.item_code && <span className="ms-2 break-words text-muted-foreground [overflow-wrap:anywhere]">{row.item_name}</span>}
          </div>
          <span className="shrink-0 text-sm tabular-nums" aria-label={columns.find((column) => column.field === "qty")?.label || "Quantity"}>{row.qty ?? "—"} {row.uom || row.stock_uom || ""}</span>
          {(row.s_warehouse || row.t_warehouse) && <span className="min-w-0 break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">{[row.s_warehouse, row.t_warehouse].filter(Boolean).join(" → ")}</span>}
          <div className="ms-auto shrink-0">{renderActions(rowIndex)}</div>
        </div> : <div key={rowIndex} className="border-b border-border/60 px-3 py-2">
          <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-muted-foreground">{t("common.row", { n: rowIndex + 1 })}</span>{renderActions(rowIndex)}</div>
          <dl className={`grid min-w-0 grid-cols-2 gap-x-3 gap-y-2 ${responsiveCards ? "lg:grid-cols-4" : ""}`}>
            {visibleColumns.map((col) => <div key={col.field} className={`min-w-0 ${["item_code", "item_name", "description", "operation"].includes(col.field) ? "col-span-2" : ""}`}><dt className="text-xs text-muted-foreground">{operationLabel(col, row)}</dt><dd className="mt-0.5 min-w-0 text-sm">{renderCell(row, col, rowIndex, true)}</dd></div>)}
          </dl>
          {bomOperationApprovals && <div className="mt-2">{renderBomOperationApprovals(row, rowIndex)}</div>}
          {rowAttachments && <div className="mt-2">{renderAttachmentActions(row, rowIndex)}</div>}
        </div>)}
        {totalField && totalColumnIndex >= 0 && <div className="flex justify-between gap-2 border-t border-border px-3 py-2 text-sm"><span className="text-muted-foreground">{t(totalField === "custom_purchase_amount" ? "bomForm.totalPurchaseAmount" : "bomForm.totalAmount")}</span><span className="font-semibold tabular-nums">{currency ? `${currency} ` : ""}{precisionSupported ? formatBomNumber(total, bomDisplayPrecision(totalField, "Currency", precision?.[totalField])) : total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>}
      </div>
      {workOrderMaterialRows && data.length > 0 && <Pagination currentPage={activeMaterialPage} totalPages={materialTotalPages} totalItems={materialRows.length} pageSize={materialPageSize} onPageChange={setMaterialPage} showRange className="justify-end px-3 py-2" />}
      {!responsiveCards && <div className={fillHeight ? "hidden min-h-0 flex-1 flex-col md:flex" : "hidden md:block"}>
        <Table className="[&_td]:px-3 [&_td]:py-1" containerClassName={fillHeight ? "min-h-0 flex-1 overflow-auto overscroll-contain" : parentScroll ? "overflow-x-auto" : "max-h-[min(28rem,55dvh)] overflow-auto overscroll-contain"} containerProps={{ tabIndex: 0, role: "region", "aria-label": title }}>
          <TableHeader className="sticky top-0 z-10 bg-table-header shadow-hairline [&_tr]:border-border/70">
            <TableRow className="hover:bg-transparent">
              <TableHead className={`${headClass} w-10`}>#</TableHead>

              {visibleColumns.map((col) => (
                <TableHead key={col.field} className={`${headClass} ${columnWidth(col)}`}>{tableDays && col.field === "time_in_mins" ? t("manufacturing.estimatedDays") : col.label}</TableHead>
              ))}

              {bomOperationApprovals && <TableHead className={`${headClass} min-w-[22rem]`}>{t("manufacturing.holdPoint", { defaultValue: "Hold Point" })}</TableHead>}
              {rowAttachments && <TableHead className={headClass}>{t("attachments.open")}</TableHead>}
              <TableHead className={`${headClass} w-20 text-end`}>{t("common.actions")}</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {data.length === 0 ? (
              <TableRow>
                <TableCell colSpan={visibleColumns.length + 2 + (rowAttachments ? 1 : 0) + (bomOperationApprovals ? 1 : 0)}>
                  {emptyMessage}
                </TableCell>
              </TableRow>
            ) : (
              data.map((row, rowIndex) => (
                <TableRow key={rowIndex} className="border-border/50 hover:bg-primary/[0.05]">
                  {/* INDEX */}
                  <TableCell className="text-muted-foreground">
                    {rowIndex + 1}
                  </TableCell>

                  {/* FIELDS */}
                  {visibleColumns.map((col) => (
                    <TableCell key={col.field} className={columnWidth(col)}>
                      {renderCell(row, col, rowIndex)}
                    </TableCell>
                  ))}

                  {bomOperationApprovals && <TableCell className="min-w-[22rem] align-top">{renderBomOperationApprovals(row, rowIndex)}</TableCell>}
                  {rowAttachments && <TableCell>{renderAttachmentActions(row, rowIndex)}</TableCell>}
                  <TableCell>
                    {renderActions(rowIndex)}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
          {totalField && totalColumnIndex >= 0 && <TableFooter className="sticky bottom-0 z-10 bg-card">
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={totalColumnIndex + 1} className="text-end text-muted-foreground">
                {t(totalField === "custom_purchase_amount" ? "bomForm.totalPurchaseAmount" : "bomForm.totalAmount")}
              </TableCell>
              <TableCell className="font-semibold tabular-nums">
                {currency ? `${currency} ` : ""}{precisionSupported ? formatBomNumber(total, bomDisplayPrecision(totalField, "Currency", precision?.[totalField])) : total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </TableCell>
              <TableCell colSpan={visibleColumns.length - totalColumnIndex + (rowAttachments ? 1 : 0) + (bomOperationApprovals ? 1 : 0)} />
            </TableRow>
          </TableFooter>}
        </Table>
      </div>}

      </>}

      {precisionSupported && precisionState.key === precisionKey && precisionState.error && <p role="alert" className="text-xs text-destructive">{t("bomForm.precisionUnavailable")}</p>}

      {rowAttachments && attachmentRow != null && data[attachmentRow] && <AppModal show onClose={() => setAttachmentRow(null)} width="lg"
        title={`${t("attachments.open")} · ${data[attachmentRow].item_code || data[attachmentRow].operation_head || attachmentRow + 1}`}>
        {workOrderAttachments && workOrderAttachmentsEnabled !== true ? <p role={workOrderAttachmentsEnabled === false ? "alert" : undefined} className="text-sm text-muted-foreground">{workOrderAttachmentsEnabled === null ? t("common.loading") : t("manufacturing.workOrderAttachmentsDisabled", { defaultValue: "Work Order attachments are disabled or unavailable in the attachment settings. Ask an administrator to enable them." })}</p> : <AttachmentsPanel key={`${(scheduleAttachments ? scheduleName : workOrderAttachments ? workOrderName : bomName) || "new"}-${data[attachmentRow].name || attachmentRow}`} doctype={scheduleAttachments ? "Operation Schedule Plan" : workOrderAttachments ? "Work Order" : "BOM"}
          docname={(scheduleAttachments ? scheduleName : workOrderAttachments ? workOrderName : bomName) && data[attachmentRow].name ? (scheduleAttachments ? scheduleName : workOrderAttachments ? workOrderName : bomName) : null} bomItem={bomAttachments ? data[attachmentRow].name : undefined} scheduleItem={scheduleAttachments ? data[attachmentRow].name : undefined} operationItem={workOrderAttachments ? data[attachmentRow].name : undefined} readOnly={disabled} />}
      </AppModal>}
      <AppModal show={Boolean(planAttachmentScope)} onClose={() => setPlanAttachmentScope(null)} width="lg" title={`${t("manufacturing.plannedAttachments", { defaultValue: "Plan files" })} · ${planAttachmentScope?.label || ""}`}>
        {planAttachmentScope && resolvedPlanName && <AttachmentsPanel doctype="Operation Schedule Plan" docname={resolvedPlanName} scheduleItem={planAttachmentScope.row} readOnly />}
      </AppModal>
      {editingRow != null && data[editingRow] && <AppModal show onClose={cancelRowEditor} width={onOperationRulesChange ? "xl" : "lg"}
        contentClassName={onOperationRulesChange && !compactBomOperations ? "h-[min(85vh,52rem)]" : undefined}
        bodyClassName={onOperationRulesChange ? compactBomOperations ? "px-3 py-6" : "px-0 py-2 sm:py-2 md:overflow-hidden" : precisionDoctype === "BOM Item" || dateRangeFields ? "py-6" : undefined}
        preventOutsideClose={!!onOperationRulesChange}
        title={`${title} · ${t("common.row", { n: editingRow + 1 })}`}
        footer={disabled ? <Button type="button" variant="outline" onClick={cancelRowEditor}>{t("common.close")}</Button> : <><Button type="button" variant="outline" onClick={cancelRowEditor}>{t("common.cancel")}</Button><Button type="button" onClick={closeRowEditor}>{t("common.done")}</Button></>}>
        <div className={onOperationRulesChange ? `flex min-h-0 flex-col md:flex-row ${compactBomOperations ? "" : "md:h-full"}` : undefined}>
        <section className={onOperationRulesChange ? `min-w-0 md:w-1/2 ${compactBomOperations ? "px-3 py-0" : "px-5 py-4 md:overflow-y-auto md:overscroll-contain"}` : undefined}>
        {onOperationRulesChange && <h3 className="mb-3 text-sm font-semibold">{t("production.operationDetails")}</h3>}
        {workOrderAttachments && <Button type="button" variant="outline" size="sm" className="mb-3" onClick={() => setAttachmentRow(editingRow)}>{t("attachments.open")}</Button>}
        {singleScrollOperationEditor && scheduleState.key === scheduleKey && scheduleState.error && <p role="alert" className="mb-3 text-xs text-destructive">{scheduleState.error}</p>}
        {singleScrollOperationEditor && renderOperationComparison(data[editingRow], true)}
        <div className={onOperationRulesChange ? `${compactBomOperations ? "grid gap-3" : "grid gap-4"} xl:grid-cols-2` : "grid gap-4 sm:grid-cols-2"}>
          {importantColumns.map(renderEditorColumn)}
        </div>
        {otherColumns.length > 0 && <details className="mt-3 border-t border-border pt-2"><summary className="cursor-pointer text-sm font-medium">{t("workOrderForm.moreItemDetails")}</summary><div className="grid gap-3 pt-3 sm:grid-cols-2">{otherColumns.map(renderEditorColumn)}</div></details>}
        {precisionDoctype === "BOM Item" && bomItemPricing?.item === editingBomItem && bomItemPricing.error && <p role="alert" className="mt-2 text-xs text-destructive">{t("store.form.estimateFailed")}</p>}
        </section>
        {onOperationRulesChange && <div className={`min-w-0 border-t border-border bg-muted/20 md:w-1/2 md:border-s md:border-t-0 ${compactBomOperations ? "px-3 py-3 md:py-0" : "px-5 py-4 md:overflow-y-auto md:overscroll-contain"}`}><OperationApprovals operation={data[editingRow]} operations={data} rules={operationRules || []} onChange={onOperationRulesChange} onChoiceChange={approvalChoiceOverride ? () => handleChange(editingRow, "custom_approval_override", 1) : undefined} disabled={disabled} embedded /></div>}
        </div>
      </AppModal>}
    </div>
  );
}
