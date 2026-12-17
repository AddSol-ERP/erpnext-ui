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
  totalField,
  calculateBasePriceAmount = false,
  currency,
  fillHeight = false,
  parentScroll = false,
  singleScrollOperationEditor = false,
  simplifiedMaterialEditor = false,
  inlineBomFields = false,
  precisionDoctype,
  attachmentDoctype,
  attachmentDocname,
  approvalOperations,
  operationRules,
  onOperationRulesChange,
  approvalChoiceOverride = false,
  dateRangeFields,
  allowRowCancel = false,
  resourceFields,
  inlineVendorFiles = false,
  responsiveCards = false,
  company,
}) {
  const { t } = useTranslation();
  const title = titleProp ?? t("common.items");
  const rowAttachments = bomAttachments || scheduleAttachments;
  const toast = useToast();
  const [data, setData] = useState(value || []);
  const [editingRow, setEditingRow] = useState(null);
  const dataRef = useRef(value || []);
  const rowSnapshot = useRef(null);
  const rowEditVersion = useRef(0);
  const rowStructureVersion = useRef(0);
  const [attachmentRow, setAttachmentRow] = useState(null);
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
  const rowActionLabel = t(disabled ? "common.view" : "common.edit");
  const RowActionIcon = disabled ? Eye : Pencil;
  const totalColumnIndex = visibleColumns.findIndex((column) => column.field === totalField);
  const cellValue = (row, field) => inlineBomFields && field === "custom_purchase_amount" && row.qty !== "" && row.custom_purchase_rate !== "" && row.qty != null && row.custom_purchase_rate != null
    ? Number(row.qty) * Number(row.custom_purchase_rate)
    : row[field];
  const total = totalField ? data.reduce((sum, row) => {
    const value = Number(cellValue(row, totalField));
    return Number.isFinite(value) ? sum + value : sum;
  }, 0) : null;
  const displayValue = (row, column) => {
    const value = cellValue(row, column.field);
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
    update([...data, newRow]);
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
  const renderCell = (row, col, rowIndex, mobile = false) => (
    inlineBomFields && !disabled && !col.readOnly && col.type === "number" && ["qty", "stock_qty", "rate", "custom_purchase_rate", "hour_rate", "time_in_mins"].includes(col.field) && !(col.field === "rate" && row.is_stock_item != null && Number(row.is_stock_item) === 1) ? (
      precisionSupported && isBomMoneyField(col.field, col.fieldtype) ? <BomMoneyInput className={`${mobile ? "w-full" : "w-24"} h-7 px-2 text-end text-xs tabular-nums`} value={row[col.field] ?? ""} aria-label={`${col.label} · ${t("common.row", { n: rowIndex + 1 })}`} onChange={(value) => handleChange(rowIndex, col.field, value)} /> : <Input type="number" step="any" className={`${mobile ? "w-full" : "w-24"} h-7 px-2 text-end text-xs tabular-nums`} value={row[col.field] ?? ""}
        aria-label={`${col.label} · ${t("common.row", { n: rowIndex + 1 })}`} onChange={(event) => handleChange(rowIndex, col.field, event.target.value)} />
    ) : col.type === "attach" && /^\/(?:private\/)?files\//.test(row[col.field] || "") ? (
      <a className={mobile ? "block break-all text-primary underline" : "block max-w-72 truncate text-primary underline"} href={row[col.field]} target="_blank" rel="noopener noreferrer">{row[col.field].split("/").pop()}</a>
    ) : <span className={mobile ? "block break-words [overflow-wrap:anywhere]" : "block max-w-72 truncate"} title={displayValue(row, col)}>{displayValue(row, col)}</span>
  );
  const renderActions = (rowIndex) => <div className="flex items-center justify-end gap-1">
    <Button type="button" variant="ghost" size="icon-sm" onClick={() => editRow(rowIndex)} aria-label={`${rowActionLabel} · ${t("common.row", { n: rowIndex + 1 })}`} title={rowActionLabel}><RowActionIcon /></Button>
    {!disabled && <Button type="button" variant="ghost" size="icon-sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => deleteRow(rowIndex)} aria-label={`${t("common.delete")} · ${t("common.row", { n: rowIndex + 1 })}`}><Trash2 /></Button>}
  </div>;

  const editorColumns = columns.filter((column) => {
    if (column.hideInEditor) return false;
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
  const renderEditorColumn = (column) => column.type === "checkbox" ? <div key={column.field} className="flex min-h-8 items-center gap-2 text-sm md:min-h-7">
            <FieldRenderer id={`child-row-${column.field}`} type={column.type} value={data[editingRow][column.field]} options={column.options}
              disabled={disabled || column.readOnly} onChange={(next) => handleChange(editingRow, column.field, next)} />
            <label htmlFor={`child-row-${column.field}`}>{column.label}{column.required && !disabled && <span className="ms-1 text-destructive">*</span>}</label>
          </div> : <FormField key={column.field} htmlFor={`child-row-${column.field}`} label={column.label} required={(column.required || (resourceFields && column.field === resourceFields[data[editingRow]?.resource_source])) && !disabled} className={column.type === "link" && column.options === "Item" ? "sm:col-span-2" : undefined}>
            {column.field === "operation_row" && approvalOperations ? <FormSelect value={data[editingRow][column.field] || ""} placeholder={t("production.selectOperation")} options={approvalOperations.filter((operation) => operation.name).map((operation, index) => ({ value: operation.name, label: `${index + 1}. ${operation.operation || "—"}` }))} disabled={disabled} onChange={(next) => handleChange(editingRow, column.field, next)} /> : precisionSupported && column.type === "number" && isBomMoneyField(column.field, column.fieldtype) ? <BomMoneyInput aria-label={column.label} value={precisionDoctype === "BOM Item" && column.field === totalField ? cellValue(data[editingRow], column.field) : data[editingRow][column.field]} disabled={disabled || column.readOnly || (precisionDoctype === "BOM Item" && column.field === totalField)} onChange={(next) => handleChange(editingRow, column.field, next)} /> : <FieldRenderer id={`child-row-${column.field}`} type={column.type} value={precisionDoctype === "BOM Item" && column.field === totalField ? cellValue(data[editingRow], column.field) : column.field === "custom_pricing_uom" && bomItemPricing?.item === editingBomItem ? (data[editingRow][column.field] || bomItemPricing.state?.pricing_uom || "") : (disabled || column.readOnly) && precisionSupported && ["Currency", "Float"].includes(column.fieldtype) && precision?.[column.field] != null && data[editingRow][column.field] != null && data[editingRow][column.field] !== "" ? Number(data[editingRow][column.field]).toFixed(precision[column.field]) : data[editingRow][column.field]} options={column.options} filters={editorFilters(column) || (column.options === "UI Operation Approval Instruction" ? { enabled: 1, ...(data[editingRow].perspective ? { perspective: data[editingRow].perspective } : {}), ...(data[editingRow].approval_point ? { approval_point: data[editingRow].approval_point } : {}) } : undefined)}
              disabled={disabled || column.readOnly || (precisionDoctype === "BOM Item" && column.field === totalField)} attachmentDoctype={attachmentDoctype} attachmentDocname={attachmentDocname} attachmentField={column.field} onChange={(next) => handleChange(editingRow, column.field, next)} />}
            {pricingSide && column.field === "custom_chargeable_qty" && <UomPricingEstimate row={data[editingRow]} side={pricingSide} readOnly={disabled || !!data[editingRow].docstatus} fixedMoneyDecimals={precisionDoctype === "BOM Item"} />}
          </FormField>;

  if (inlineVendorFiles) return <InlineVendorFiles title={title} value={data} onChange={update} disabled={disabled} attachmentDoctype={attachmentDoctype} attachmentDocname={attachmentDocname} />;

  // Keep row creation and editor state here even when the section owns the heading.
  const addButton = !disabled && (
    <Button type="button" size="sm" onClick={addRow}>
      <Plus />
      {t("common.addRow")}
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

      <div className={`${responsiveCards ? "" : "md:hidden "}${fillHeight ? "min-h-0 flex-1 overflow-y-auto overscroll-contain" : parentScroll || responsiveCards ? "" : "max-h-[min(28rem,55dvh)] overflow-y-auto overscroll-contain"}`} role="region" aria-label={title} tabIndex={0}>
        {data.length === 0 ? emptyMessage : data.map((row, rowIndex) => responsiveCards ? <div key={rowIndex} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/60 px-3 py-2 sm:flex-nowrap">
          <div className="min-w-0 flex-1 basis-40 text-sm" title={[row.item_code, row.item_name].filter(Boolean).join(" · ")}>
            <span className="break-words font-medium [overflow-wrap:anywhere]">{row.item_code || "—"}</span>{row.item_name && row.item_name !== row.item_code && <span className="ms-2 break-words text-muted-foreground [overflow-wrap:anywhere]">{row.item_name}</span>}
          </div>
          <span className="shrink-0 text-sm tabular-nums" aria-label={columns.find((column) => column.field === "qty")?.label || "Quantity"}>{row.qty ?? "—"} {row.uom || row.stock_uom || ""}</span>
          {(row.s_warehouse || row.t_warehouse) && <span className="min-w-0 break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">{[row.s_warehouse, row.t_warehouse].filter(Boolean).join(" → ")}</span>}
          <div className="ms-auto shrink-0">{renderActions(rowIndex)}</div>
        </div> : <div key={rowIndex} className="border-b border-border/60 px-3 py-2">
          <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-muted-foreground">{t("common.row", { n: rowIndex + 1 })}</span>{renderActions(rowIndex)}</div>
          <dl className={`grid min-w-0 grid-cols-2 gap-x-3 gap-y-2 ${responsiveCards ? "lg:grid-cols-4" : ""}`}>
            {visibleColumns.map((col) => <div key={col.field} className={`min-w-0 ${["item_code", "item_name", "description", "operation"].includes(col.field) ? "col-span-2" : ""}`}><dt className="text-xs text-muted-foreground">{col.label}</dt><dd className="mt-0.5 min-w-0 text-sm">{renderCell(row, col, rowIndex, true)}</dd></div>)}
          </dl>
          {rowAttachments && <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => { setEditingRow(null); setAttachmentRow(rowIndex); }}>{t("attachments.open")}</Button>}
        </div>)}
        {totalField && totalColumnIndex >= 0 && <div className="flex justify-between gap-2 border-t border-border px-3 py-2 text-sm"><span className="text-muted-foreground">{t(totalField === "custom_purchase_amount" ? "bomForm.totalPurchaseAmount" : "bomForm.totalAmount")}</span><span className="font-semibold tabular-nums">{currency ? `${currency} ` : ""}{precisionSupported ? formatBomNumber(total, bomDisplayPrecision(totalField, "Currency", precision?.[totalField])) : total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>}
      </div>
      {!responsiveCards && <div className={fillHeight ? "hidden min-h-0 flex-1 flex-col md:flex" : "hidden md:block"}>
        <Table className="[&_td]:px-3 [&_td]:py-1" containerClassName={fillHeight ? "min-h-0 flex-1 overflow-auto overscroll-contain" : parentScroll ? "overflow-x-auto" : "max-h-[min(28rem,55dvh)] overflow-auto overscroll-contain"} containerProps={{ tabIndex: 0, role: "region", "aria-label": title }}>
          <TableHeader className="sticky top-0 z-10 bg-table-header shadow-hairline [&_tr]:border-border/70">
            <TableRow className="hover:bg-transparent">
              <TableHead className={`${headClass} w-10`}>#</TableHead>

              {visibleColumns.map((col) => (
                <TableHead key={col.field} className={`${headClass} ${columnWidth(col)}`}>{col.label}</TableHead>
              ))}

              {rowAttachments && <TableHead className={headClass}>{t("attachments.open")}</TableHead>}
              <TableHead className={`${headClass} w-20 text-end`}>{t("common.actions")}</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {data.length === 0 ? (
              <TableRow>
                <TableCell colSpan={visibleColumns.length + 2 + (rowAttachments ? 1 : 0)}>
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

                  {rowAttachments && <TableCell><Button type="button" variant="outline" size="sm" onClick={() => { setEditingRow(null); setAttachmentRow(rowIndex); }}>{t("attachments.open")}</Button></TableCell>}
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
              <TableCell colSpan={visibleColumns.length - totalColumnIndex + (rowAttachments ? 1 : 0)} />
            </TableRow>
          </TableFooter>}
        </Table>
      </div>}

      {precisionSupported && precisionState.key === precisionKey && precisionState.error && <p role="alert" className="text-xs text-destructive">{t("bomForm.precisionUnavailable")}</p>}

      {rowAttachments && attachmentRow != null && data[attachmentRow] && <AppModal show onClose={() => setAttachmentRow(null)} width="lg"
        title={`${t("attachments.open")} · ${data[attachmentRow].item_code || data[attachmentRow].operation_head || attachmentRow + 1}`}>
        <AttachmentsPanel key={`${(scheduleAttachments ? scheduleName : bomName) || "new"}-${data[attachmentRow].name || attachmentRow}`} doctype={scheduleAttachments ? "Operation Schedule Plan" : "BOM"}
          docname={(scheduleAttachments ? scheduleName : bomName) && data[attachmentRow].name ? (scheduleAttachments ? scheduleName : bomName) : null} bomItem={bomAttachments ? data[attachmentRow].name : undefined} scheduleItem={scheduleAttachments ? data[attachmentRow].name : undefined} readOnly={disabled} />
      </AppModal>}
      {editingRow != null && data[editingRow] && <AppModal show onClose={cancelRowEditor} width={onOperationRulesChange ? "xl" : "lg"}
        contentClassName={onOperationRulesChange && !compactBomOperations ? "h-[min(85vh,52rem)]" : undefined}
        bodyClassName={onOperationRulesChange ? compactBomOperations ? "px-3 py-6" : "px-0 py-2 sm:py-2 md:overflow-hidden" : precisionDoctype === "BOM Item" || dateRangeFields ? "py-6" : undefined}
        preventOutsideClose={!!onOperationRulesChange}
        title={`${title} · ${t("common.row", { n: editingRow + 1 })}`}
        footer={disabled ? <Button type="button" variant="outline" onClick={cancelRowEditor}>{t("common.close")}</Button> : <><Button type="button" variant="outline" onClick={cancelRowEditor}>{t("common.cancel")}</Button><Button type="button" onClick={closeRowEditor}>{t("common.done")}</Button></>}>
        <div className={onOperationRulesChange ? `flex min-h-0 flex-col md:flex-row ${compactBomOperations ? "" : "md:h-full"}` : undefined}>
        <section className={onOperationRulesChange ? `min-w-0 md:w-1/2 ${compactBomOperations ? "px-3 py-0" : "px-5 py-4 md:overflow-y-auto md:overscroll-contain"}` : undefined}>
        {onOperationRulesChange && <h3 className="mb-3 text-sm font-semibold">{t("production.operationDetails")}</h3>}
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
