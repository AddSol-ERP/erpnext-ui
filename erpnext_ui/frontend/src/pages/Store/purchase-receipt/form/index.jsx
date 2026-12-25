import { CONTAINER_TIER } from "../../../../config/containers";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ClipboardList,
  ClipboardCheck,
  Plus,
  Trash2,
  Info,
  Lock,
  Pencil,
  Printer,
  Truck,
  QrCode,
} from "lucide-react";
import { get, getMethod, post } from "../../../../services/api";
import ReceiptTaxes from "../components/ReceiptTaxes";
import { receiptOrderCompatible } from "../../../../lib/receiptOrders";
import { requiresPurchaseInspection } from "../../../../lib/receiptInspection";
import { isReceiptRowInspected } from "../../../../lib/inspectionTracking";
import { receiptChargeable, receiptChargeableVariance } from "../../../../lib/receiptChargeable";
import { saveDocument, submitDocument } from "../../../../lib/docTransition";
import {
  withCleanChildRows,
  stripChildRow,
  nextRid,
} from "../../../../lib/childRows";
import { FormField } from "../../../../components/FormField";
import FormSection from "../../../../components/FormSection";
import FormErrorSummary from "../../../../components/FormErrorSummary";
import LinkField from "../../../../components/LinkField";
import AppModal from "../../../../components/AppModal";
import { AttachDialog, RequiredAttachmentDialog } from "../../../../components/Attachments";
import { focusFirstError } from "../../../../lib/formValidation";
import { useHeader } from "../../../../context/HeaderContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { localDateISO } from "../../../../utils/localDateTime";
import {
  needsMeasuredTotal,
  parseSerials,
  serialCount,
  validateBatch,
  validateLineRow,
  validateSerials,
  estimatedLineWeight,
} from "../../../../lib/receiptConversion";
import ReceiptItemWorkbench from "../components/ReceiptItemWorkbench";
import ReceiptLineDialog from "../components/ReceiptLineDialog";
import ConfirmDialog from "../../../../components/ConfirmDialog";
import { deleteDocument } from "../../../../lib/docTransition";

/**
 * Receive material into the store -- a Purchase Receipt.
 *
 * Two ways in, one form:
 *
 *   /store/purchase-receipt/new?po=PO-0001  mapped from a Purchase Order
 *   /store/purchase-receipt/new             no PO, items added by hand
 *
 * ---------------------------------------------------------------------------
 * WHY A PICKER, NOT A LIST OF EVERY LINE
 * ---------------------------------------------------------------------------
 * A PO can carry dozens of lines (`PUR-ORD-2026-00010` has 28). Rendering all of
 * them as cards meant a shopfloor user receiving three items had to read a
 * full-height stack to find three rows, and every row looked equally
 * actionable whether or not it had already been received. So the outstanding
 * lines live in a `available` catalogue and only the lines the user picks reach
 * `doc.items` -- the receipt itself, and what gets saved.
 *
 * The catalogue is whatever ERPNext's own `make_purchase_receipt` returns. Its
 * map condition (purchase_order.py:782-786) already drops lines that are fully
 * received or `delivered_by_supplier`, so "outstanding" is ERPNext's answer,
 * not one re-derived here. Nothing in this file computes an outstanding
 * quantity.
 *
 * ---------------------------------------------------------------------------
 * ERPNEXT CONSTRAINTS THIS SCREEN IS BUILT AROUND (v15 source)
 * ---------------------------------------------------------------------------
 * 1. `validate_with_previous_doc` (purchase_receipt.py:306-316) compares
 *    **project, uom and item_code** against the PO line for any row carrying a
 *    `purchase_order_item`; a mismatch throws. So on a PO row the received UOM
 *    is fixed. `conversion_factor` is NOT in that list, so it is never
 *    compared -- see lib/receiptConversion.js, which owns the arithmetic and
 *    the reasoning.
 * 2. Duplicate `purchase_order_item` throws (transaction_base.py:109), blocked
 *    here. The picker keys on `purchase_order_item`, not `item_code`, because
 *    ERPNext permits one item on several lines (:317).
 * 3. `validate_uom_is_integer("stock_uom", "stock_qty")`
 *    (purchase_receipt.py:276-278) checks the STOCK qty against the STOCK UOM's
 *    whole-number flag. `validateLineRow` mirrors this exactly; the previous
 *    version checked the transaction qty against the transaction UOM, which is
 *    a different pair and is not what the server enforces.
 * 4. A future `posting_date` throws (purchase_receipt.py:268).
 * 5. With `Buying Settings.maintain_same_rate` on and action "Stop"
 *    (transaction_base.py:165-172), a rate differing from the PO by >= 0.01
 *    throws unless the user holds `role_to_override_stop_action`. On this site
 *    that setting is on with no override role, so the rate is read-only on PO
 *    rows. It is read at runtime rather than hardcoded so an admin changing
 *    the setting needs no code change.
 */


/**
 * Below `lg` the items table stops being a table and becomes a stack of
 * labelled rows.
 *
 * Its intrinsic width is 640px -- `min-w-[640px]` is not decoration, it is
 * what keeps six columns from collapsing -- while the content area is the
 * viewport minus 281px of shell chrome, so it only fits from ~921px up. Below
 * that a phone user would have to swipe sideways to reach Rate, Amount and the
 * edit/delete buttons, which AGENTS.md forbids for an ordinary table.
 *
 * This re-flows ONE DOM rather than rendering a second, hand-written card
 * layout beside the table: this table also carries the tax rows and a
 * `colSpan` totals footer, and a duplicate of those would be a second copy of
 * the receipt's arithmetic to keep in sync forever. Only `display` changes --
 * every cell keeps its value and its actions, and `data-label` supplies the
 * column header a phone can no longer see.
 *
 * `content: attr(data-label)` on a cell with no `data-label` is invalid at
 * computed-value time and resolves to `none`, so the item cell (its own
 * heading) and the empty spacer cells emit nothing.
 */
const RECEIPT_TABLE_REFLOW = [
  "max-lg:min-w-0 lg:min-w-[640px]",
  "max-lg:[&_thead]:hidden",
  "max-lg:[&_tbody]:divide-y-0",
  "max-lg:[&_tbody>tr]:my-2 max-lg:[&_tbody>tr]:block max-lg:[&_tbody>tr]:bg-card max-lg:[&_tbody>tr]:px-3 max-lg:[&_tbody>tr]:py-1.5 max-lg:[&_tbody>tr]:ring-1 max-lg:[&_tbody>tr]:ring-foreground/10",
  "max-lg:[&_tbody_td]:block max-lg:[&_tbody_td]:px-0 max-lg:[&_tbody_td]:py-1 max-lg:[&_tbody_td]:text-start",
  "max-lg:[&_tbody_td:empty]:hidden",
  "max-lg:[&_tbody_td]:before:content-[attr(data-label)] max-lg:[&_tbody_td]:before:block max-lg:[&_tbody_td]:before:text-[11px] max-lg:[&_tbody_td]:before:font-medium max-lg:[&_tbody_td]:before:tracking-wide max-lg:[&_tbody_td]:before:text-muted-foreground",
  "max-lg:[&_tfoot_tr]:flex max-lg:[&_tfoot_tr]:items-baseline max-lg:[&_tfoot_tr]:justify-between max-lg:[&_tfoot_tr]:gap-3 max-lg:[&_tfoot_tr]:py-1",
  "max-lg:[&_tfoot_th]:px-0 max-lg:[&_tfoot_th]:text-start max-lg:[&_tfoot_td]:px-0 max-lg:[&_tfoot_td:empty]:hidden",
].join(" ");

const todayISO = localDateISO;

/**
 * Client-only and server-derived keys on a Purchase Receipt Item.
 *
 * `_rid` and `measured_total` are ours: the first is the row key, the second an
 * input that exists only to derive the factor. Neither is a field, and sending
 * either produces an unknown-attribute error. `transfer_qty` /
 * `received_stock_qty` are read_only and re-derived server-side, so a stale value
 * is discarded at best.
 */
const RECEIPT_ITEM_CLIENT_FIELDS = [
  "_rid",
  "measured_total",
  "pending_qty",
  "rate_from_po",
  "factor_from_po",
  "factor_source_po",
  "conversion_source",
  "weight_per_unit",
  "transfer_qty",
  "received_stock_qty",
  "tracking_serials",
  "tracking_batches",
  "tracking_load_error",
  "supplier_weight_defaulted",
  // UOM based pricing: `custom_rate_per_pricing_uom` MUST be sent, never
  // stripped. The server's `_apply_uom_pricing` reads it as the authoritative
  // rate-per-pricing-UOM and derives `rate`/`amount` from it. Stripping it
  // would push the server onto the `rate` fallback -- which is already the
  // derived standard rate -- and double-apply the per-unit factor.
];

/** Strip everything that must not leave the browser. */
function toSavePayload(doc) {
  const payload = withCleanChildRows(doc, { extra: RECEIPT_ITEM_CLIENT_FIELDS });
  // The receipt quantity is the amount physically received. Rejected quantity
  // is determined by quality inspection, not entered before inspection.
  payload.taxes = (payload.taxes || []).map((tax) => stripChildRow(tax));
  payload.items = payload.items.map((row) => ({
    ...row,
    rejected_qty: 0,
    received_qty: Number(row.qty) || 0,
  }));
  return payload;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

export default function PurchaseReceiptForm() {
  const { name } = useParams();
  const [searchParams] = useSearchParams();
  // HashRouter reuses this route between receipts. The mount-only loader
  // must never leave the previous receipt's lines under a new document ID.
  const identity = name ? `receipt:${name}` : `new:${searchParams.get("po") || ""}`;
  return <ReceiptDocument key={identity} name={name} searchParams={searchParams} />;
}

function ReceiptDocument({ name, searchParams }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { setHeader } = useHeader();
  const { t } = useTranslation();

  const isEdit = !!name;
  // The PO name rides in the URL so nothing is written until Save: abandoning
  // the form leaves no half-created receipt, and a reload re-maps cleanly.
  const poName = searchParams.get("po");
  const fromPo = !!poName;

  const [loading, setLoading] = useState(!!(isEdit || poName));
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});

  const [doc, setDoc] = useState({
    supplier: "",
    company: !isEdit ? location.state?.projectContext?.company || "" : "",
    project: !isEdit ? location.state?.projectContext?.project || "" : "",
    posting_date: todayISO(),
    set_warehouse: "",
    currency: "",
    conversion_rate: 1,
    items: [],
    docstatus: 0,
  });
  const [submittedInspections, setSubmittedInspections] = useState([]);
  const [inspectionsLoading, setInspectionsLoading] = useState(true);
  const [inspectionLoadError, setInspectionLoadError] = useState(false);

  /**
   * Outstanding PO lines not yet added to this receipt. Display-only: it never
   * reaches the saved payload.
   */
  const [available, setAvailable] = useState([]);
  const [selectedPurchaseOrders, setSelectedPurchaseOrders] = useState([]);
  const [activePurchaseOrder, setActivePurchaseOrder] = useState(poName || "");
  const hasPurchaseOrders = fromPo || selectedPurchaseOrders.length > 0;
  const [purchaseOrderDrafts, setPurchaseOrderDrafts] = useState({});
  const [purchaseOrderSourceValues, setPurchaseOrderSourceValues] = useState({});
  const [createdReceipts, setCreatedReceipts] = useState([]);
  const [taxesTouched, setTaxesTouched] = useState(false);
  const [taxDefaultsError, setTaxDefaultsError] = useState("");
  const [taxDefaultsLoading, setTaxDefaultsLoading] = useState(false);
  const [taxPreview, setTaxPreview] = useState(null);
  const [taxPreviewError, setTaxPreviewError] = useState("");
  const [automaticTaxRows, setAutomaticTaxRows] = useState(false);
  const [taxPreviewLoading, setTaxPreviewLoading] = useState(false);
  const [companyCurrencyResult, setCompanyCurrencyResult] = useState({ company: "", value: "", error: false });
  const companyCurrency = companyCurrencyResult.company === doc.company ? companyCurrencyResult.value : "";
  const companyCurrencyError = companyCurrencyResult.company === doc.company && companyCurrencyResult.error;
  const [purchaseOrderPickerOpen, setPurchaseOrderPickerOpen] = useState(false);
  const [purchaseOrderCandidate, setPurchaseOrderCandidate] = useState("");
  const [purchaseOrderPickerError, setPurchaseOrderPickerError] = useState("");
  const [addingPurchaseOrder, setAddingPurchaseOrder] = useState(false);

  /**
   * _rid -> { stock_uom, uoms: [{uom, must_be_whole_number}], error }
   *
   * Keyed by `_rid`, NOT by row index. The tray can be reordered and the
   * picker appends and removes, so an index-keyed cache silently attaches one
   * item's unit data to another the moment anything moves -- which shows up as
   * a wrong whole-number error or a stale total on the line that happens to
   * land on that index. Every row carries a `_rid` from creation, and row
   * mutation resolves it through `docRef` rather than closing over an index.
   */
  const [uomInfo, setUomInfo] = useState({});
  // UOM based pricing: per-row effective pricing UOM resolved from the Item
  // Group rule (and the site feature switches). Empty when pricing is off or
  // the Item has no rule, so the existing kg flow keeps rendering unchanged.
  const [pricingUomByRid, setPricingUomByRid] = useState({});

  /** row id -> the failure text from its UOM lookup, surfaced in the tray. */
  const [uomErrors, setUomErrors] = useState({});

  const [pickerOpen, setPickerOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [serialDetails, setSerialDetails] = useState(null);

  /**
   * Rate edit policy, read from Buying Settings at runtime.
   * null until loaded, and `false` on any failure: an editable rate that the
   * server will reject is worse than a read-only one, so this fails closed.
   */
  const [rateEditable, setRateEditable] = useState(false);
  const [plateConfig, setPlateConfig] = useState({ enabled: false });
  const [plateItems, setPlateItems] = useState({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  // The attach step. Two entry points: the Submit flow (attachForSubmit=true,
  // dialog footer carries Submit) and the header Attach action (browse mode,
  // footer is just Done). A draft already exists by either -- both only appear
  // when `isEdit` -- so the files have a document to hang from.
  const [showAttach, setShowAttach] = useState(false);
  const [initialAttachment, setInitialAttachment] = useState(null);
  const [attachForSubmit, setAttachForSubmit] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [printingLabels, setPrintingLabels] = useState(false);
  const plateConfigRef = useRef(plateConfig);

  const docRef = useRef(doc);
  useEffect(() => {
    docRef.current = doc;
  }, [doc]);

  const rows = useMemo(() => doc.items, [doc.items]);
  // Resolve exact child links, never item codes or a receipt-wide project.
  const links = JSON.stringify([...rows, ...available].map(({ project, purchase_order, purchase_order_item, material_request_item }) =>
    ({ project, purchase_order, purchase_order_item, material_request_item })));
  const [titles, setTitles] = useState({});
  useEffect(() => {
    if (links === "[]") return;
    let active = true;
    post("method/erpnext_ui.visibility.receipt_projects", { lines: links })
      .then(({ message }) => { if (active) setTitles({ links, names: message }); })
      .catch(() => { if (active) setTitles({}); });
    return () => { active = false; };
  }, [links]);
  const unitLabel = t("store.form.ratePerUom", { uom: "UOM" });
  const trackingItemRow = searchParams.get("item");

  useEffect(() => {
    if (!trackingItemRow || loading) return;
    requestAnimationFrame(() => {
      const target = [...document.querySelectorAll("[data-receipt-item]")]
        .find((element) => element.dataset.receiptItem === trackingItemRow);
      target?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, [trackingItemRow, loading, rows.length]);

  useEffect(() => {
    if (!doc.company) return;
    let cancelled = false;
    get("method/frappe.client.get_value", {
      doctype: "Company", filters: JSON.stringify({ name: doc.company }), fieldname: "default_currency",
    }).then((result) => {
      if (!cancelled) {
        setCompanyCurrencyResult({ company: doc.company, value: result.message?.default_currency || "", error: !result.message?.default_currency });
      }
    }).catch(() => {
      if (!cancelled) setCompanyCurrencyResult({ company: doc.company, value: "", error: true });
    });
    return () => { cancelled = true; };
  }, [doc.company]);

  // ERPNext resolves the supplier's tax rule, then falls back to the company template.
  useEffect(() => {
    if (isEdit || taxesTouched || !doc.supplier || !doc.company) return;
    let cancelled = false;
    (async () => {
      setTaxDefaultsLoading(true);
      try {
        const party = await get("method/erpnext.accounts.party.get_party_details", {
          party: doc.supplier, party_type: "Supplier", company: doc.company,
          posting_date: doc.posting_date, party_address: doc.supplier_address,
          shipping_address: doc.shipping_address, doctype: "Purchase Receipt",
          fetch_payment_terms_template: false,
        });
        let template = party.message?.taxes_and_charges;
        let taxes;
        if (template) {
          const result = await get("method/erpnext.controllers.accounts_controller.get_taxes_and_charges", {
            master_doctype: "Purchase Taxes and Charges Template", master_name: template,
          });
          taxes = result.message || [];
        } else {
          const result = await get("method/erpnext.controllers.accounts_controller.get_default_taxes_and_charges", {
            master_doctype: "Purchase Taxes and Charges Template", company: doc.company,
          });
          template = result.message?.taxes_and_charges || "";
          taxes = result.message?.taxes || [];
        }
        if (!cancelled) {
          setTaxDefaultsError("");
          setDoc((previous) => ({ ...previous, taxes_and_charges: template || "", taxes }));
        }
      } catch (e) {
        if (!cancelled) setTaxDefaultsError(e.message || t("store.receipt.taxes.defaultError"));
      } finally {
        if (!cancelled) setTaxDefaultsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [isEdit, taxesTouched, doc.supplier, doc.company, doc.posting_date, doc.supplier_address, doc.shipping_address, doc.tax_category, t]);

  // Calculate on the server so inclusive, item-specific and valuation-only taxes
  // follow the same ERPNext and site hooks as the eventual save.
  useEffect(() => {
    if (doc.docstatus || !doc.items.length || !doc.supplier || !doc.company) return;
    let cancelled = false;
    const payload = toSavePayload(doc);
    const payloadKey = JSON.stringify(payload);
    const timer = setTimeout(async () => {
      setTaxPreviewLoading(true);
      setTaxPreview(null);
      setTaxPreviewError("");
      try {
        const result = await post("method/erpnext_ui.purchase_receipt_totals.preview", {
          doc: payload, name: isEdit ? name : undefined,
        });
        if (!cancelled) {
          const calculatedTaxes = result.message?.taxes || [];
          if (!payload.taxes.length && calculatedTaxes.length && JSON.stringify(toSavePayload(docRef.current)) === payloadKey) {
            // ERPNext can add rows from item tax templates even when the table
            // is empty. Surface those rows so users can review the real total.
            setAutomaticTaxRows(true);
            setDoc((previous) => ({ ...previous, taxes: calculatedTaxes.map((row) => stripChildRow(row)) }));
          } else {
            setTaxPreview({ payloadKey, result: result.message });
          }
        }
      } catch (e) {
        if (!cancelled) setTaxPreviewError(e.message || t("store.receipt.taxes.previewError"));
      } finally {
        if (!cancelled) setTaxPreviewLoading(false);
      }
    }, 600);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [doc, isEdit, name, t]);

  /* ================= LOADERS ================= */

  const autoCompany = useCallback(async () => {
    try {
      const company =
        (
          await get("method/frappe.client.get_list", {
            doctype: "Company",
            fields: JSON.stringify(["name"]),
            limit_page_length: 1,
          })
        )?.message?.[0]?.name || "";
      if (company) {
        setDoc((p) => (p.company ? p : { ...p, company }));
      }
    } catch {
      // Non-fatal: Company can also arrive with a direct entry's item details.
    }
  }, []);

  const loadRatePolicy = useCallback(async () => {
    try {
      // Buying Settings is a Single DocType and has no `tabBuying Settings`
      // table. Read its values through the Single DocType API instead of
      // frappe.client.get_list, which raises a missing-table error.
      const [maintainSameRate, action, overrideRole] = await Promise.all(
        [
          "maintain_same_rate",
          "maintain_same_rate_action",
          "role_to_override_stop_action",
        ].map((field) =>
          get("method/frappe.client.get_single_value", {
            doctype: "Buying Settings",
            field,
          }).then((res) => res.message),
        ),
      );
      // Mirrors ERPNext: transaction_base.py:165-172 only blocks when the flag
      // is on, the action is "Stop", and the user's roles exclude the override.
      // We do not have the user's roles here, so we take the conservative
      // reading: editable only when the flag is off, or an override role is
      // configured (in which case RoleContext can grant it per-user).
      const blocked =
        !!maintainSameRate && action === "Stop";
      setRateEditable(!blocked || !!overrideRole);
    } catch {
      setRateEditable(false);
    }
  }, []);

  const loadPlateConfig = useCallback(async () => {
    try {
      const res = await get("method/erpnext_ui.api.get_purchase_receipt_capabilities");
      const settings = res.message?.weight_based || {};
      const next = {
        ...settings,
        enabled: !!settings.enable_weight_based_purchasing,
      };
      plateConfigRef.current = next;
      setPlateConfig(next);
      return next;
    } catch {
      // Other customers do not install addsol_nl_custom. A missing extension
      // means ordinary receipts, never a broken generic receiving page.
      const next = { enabled: false };
      plateConfigRef.current = next;
      setPlateConfig(next);
      return next;
    }
  }, []);

  const loadPlateStatus = useCallback(async (rid, itemCode) => {
    if (!itemCode || !plateConfigRef.current.enabled) {
      setPlateItems((p) => ({ ...p, [rid]: false }));
      return false;
    }
    try {
      const res = await get(
        "method/erpnext_ui.api.get_purchase_receipt_item_capabilities",
        { item_code: itemCode },
      );
      const isPlate = !!res.message?.weight_managed;
      setPlateItems((p) => ({ ...p, [rid]: isPlate }));
      return isPlate;
    } catch {
      setPlateItems((p) => ({ ...p, [rid]: null }));
      return null;
    }
  }, []);

  const loadUomInfo = useCallback(
    async (rid, itemCode) => {
      if (!itemCode) return;
      try {
        const response = await get(
          "method/erpnext_ui.api.get_item_uom_options",
          {
            item_code: itemCode,
          },
        );
        const message = response?.message ?? response;
        setUomInfo((p) => ({ ...p, [rid]: message }));
        setUomErrors((p) => ({ ...p, [rid]: null }));
      } catch {
        // Previously this was swallowed, which made a missing backend deployment
        // look exactly like "this item has one UOM" -- the measured-total field
        // silently disappeared with no error anywhere. Now the failure is kept
        // and rendered on the row, because a missing UOM list does not mean a
        // single-UOM item.
        setUomInfo((p) => ({
          ...p,
          [rid]: { stock_uom: "", uoms: [], failed: true },
        }));
        setUomErrors((p) => ({
          ...p,
          [rid]: t("store.receipt.uomLookupFailed"),
        }));
      }
    },
    [t],
  );

  // Resolve the effective UOM pricing UOM for an Item, if any. Mirrors
  // `loadUomInfo`: fail closed so a missing backend deployment never reprices a
  // line by accident, and a missing rule leaves the pricing UOM empty.
  const loadPricingInfo = useCallback(
    async (rid, itemCode) => {
      if (!itemCode) {
        setPricingUomByRid((p) => {
          const next = { ...p };
          delete next[rid];
          return next;
        });
        return;
      }
      try {
        const res = await get("method/erpnext_ui.api.get_item_pricing", {
          item_code: itemCode,
          side: "buying",
        });
        const message = res?.message ?? res ?? {};
        const enabled = !!message.enabled;
        const pricingUom = enabled ? message.pricing_uom || "" : "";
        setPricingUomByRid((p) => ({ ...p, [rid]: pricingUom }));
      } catch {
        setPricingUomByRid((p) => ({ ...p, [rid]: "" }));
      }
    },
    [],
  );

  const loadDoc = useCallback(async () => {
    setLoading(true);
    setInspectionsLoading(true);
    try {
      const res = await get(`resource/Purchase Receipt/${name}`);
      const d = res.data;
      const items = (d.items || []).map((r) => ({
        ...r,
        _rid: nextRid(),
        item_code: r.item_code,
        item_name: r.item_name,
        project: r.project || "",
        qty: r.qty ?? "",
        rejected_qty: 0,
        received_qty: Number(r.qty) || 0,
        uom: r.uom || "",
        stock_uom: r.stock_uom || "",
        measured_total: "",
        conversion_factor: r.conversion_factor ?? 1,
        stock_qty: r.stock_qty ?? "",
        rate: r.rate ?? "",
        warehouse: r.warehouse || "",
        rejected_warehouse: r.rejected_warehouse || "",
        purchase_order: r.purchase_order || "",
        purchase_order_item: r.purchase_order_item || "",
        rate_from_po: r.rate ?? "",
      }));
      const bundleNames = [...new Set(items.map((row) => row.serial_and_batch_bundle).filter(Boolean))];
      const inspectionsPromise = getMethod("method/erpnext_ui.quality_inspection.get_completed_incoming_inspections", {
        reference_type: "Purchase Receipt", reference_name: name,
      }).catch(() => null);
      const [bundleResults, inspectionResult] = await Promise.all([
        Promise.all(bundleNames.map(async (bundleName) => {
          try {
            const bundle = await get(
              `resource/${encodeURIComponent("Serial and Batch Bundle")}/${encodeURIComponent(bundleName)}`,
            );
            const entries = bundle?.data?.entries;
            return [bundleName, Array.isArray(entries) && entries.length ? entries : null];
          } catch {
            return [bundleName, null];
          }
        })),
        inspectionsPromise,
      ]);
      const bundleEntries = Object.fromEntries(bundleResults);
      const itemsWithTracking = items.map((row) => {
        const entries = (bundleEntries[row.serial_and_batch_bundle] || [])
          .filter((entry) => !entry.item_code || entry.item_code === row.item_code);
        const trackingSerials = [...new Set([
          ...String(row.serial_no || "").split(/[\n,]/).map((serial) => serial.trim()).filter(Boolean),
          ...entries.map((entry) => entry.serial_no).filter(Boolean),
        ])];
        const trackingBatches = [...new Set([
          row.batch_no,
          ...entries.map((entry) => entry.batch_no),
        ].filter(Boolean))];
        return { ...row, tracking_serials: trackingSerials, tracking_batches: trackingBatches, tracking_load_error: !!row.serial_and_batch_bundle && (bundleEntries[row.serial_and_batch_bundle] === null || !entries.length) };
      });
      setDoc({
        ...d,
        posting_date: d.posting_date || todayISO(),
        items: itemsWithTracking,
        docstatus: d.docstatus,
      });
      setSubmittedInspections(inspectionResult?.rows || []);
      setInspectionLoadError(!inspectionResult);
      setInspectionsLoading(false);
      setSelectedPurchaseOrders(
        [...new Set(itemsWithTracking.map((row) => row.purchase_order).filter(Boolean))],
      );

      // Warm the UOM cache so an existing receipt shows its unit data.
      await Promise.all(itemsWithTracking.map(async (r) => {
        if (r.item_code) {
          await Promise.all([
            loadUomInfo(r._rid, r.item_code),
            loadPricingInfo(r._rid, r.item_code),
            loadPlateStatus(r._rid, r.item_code),
          ]);
        }
      }));
    } catch {
      setError(t("common.failedToLoad", { name: t("store.receipt.title") }));
      setSubmittedInspections([]);
      setInspectionLoadError(true);
      setInspectionsLoading(false);
    } finally {
      setLoading(false);
    }
  }, [name, t, loadUomInfo, loadPricingInfo, loadPlateStatus]);

  /* ================= ITEMS ================= */

  const patchById = useCallback((rid, patch) => {
    setDoc((p) => ({
      ...p,
      items: p.items.map((row) =>
        row._rid === rid ? { ...row, ...patch } : row,
      ),
    }));
  }, []);

  const addFreeRow = () => {
    const rid = nextRid();
    setDoc((p) => ({
      ...p,
      items: [
        ...p.items,
        {
          _rid: rid,
          item_code: "",
          item_name: "",
          project: p.project || "",
          qty: 1,
          rejected_qty: "",
          uom: "",
          stock_uom: "",
          measured_total: "",
          // A blank direct-entry row has no source document, so the factor is a
          // placeholder rather than a rate -- and the form has to be able to tell
          // the difference when deciding whether a weight is required.
          conversion_factor: 1,
          conversion_source: "default",
          stock_qty: 1,
          rate: "",
          warehouse: p.set_warehouse || "",
          purchase_order: "",
          purchase_order_item: "",
          rate_from_po: "",
        },
      ],
    }));
    setEditing(rid);
  };

  const removeRow = (rid) => {
    setDoc((p) => ({ ...p, items: p.items.filter((r) => r._rid !== rid) }));
    setUomInfo((p) => {
      const next = { ...p };
      delete next[rid];
      return next;
    });
    setPricingUomByRid((p) => {
      const next = { ...p };
      delete next[rid];
      return next;
    });
    setUomErrors((p) => {
      const next = { ...p };
      delete next[rid];
      return next;
    });
    setAvailable((p) => p);
  };

  const addPurchaseOrder = async () => {
    const sourceName = purchaseOrderCandidate;
    if (!sourceName || addingPurchaseOrder) return;
    if (selectedPurchaseOrders.includes(sourceName)) {
      setPurchaseOrderPickerError(t("store.receipt.purchaseOrderAlreadyAdded", { po: sourceName }));
      return;
    }

    setAddingPurchaseOrder(true);
    setPurchaseOrderPickerError("");
    setError("");
    try {
      const res = await get(
        "method/erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_receipt",
        { source_name: sourceName },
      );
      const draft = Array.isArray(res.message) ? res.message[0] : res.message;
      if (!draft) throw new Error(t("store.receipt.purchaseOrderHasNoOutstandingItems", { po: sourceName }));
      const current = docRef.current;
      if (!receiptOrderCompatible(current, draft)) {
        throw new Error(t("store.receipt.taxes.incompatibleOrder"));
      }

      const catalogue = (draft.items || []).map((row) => ({
        ...row,
        item_code: row.item_code,
        item_name: row.item_name || "",
        project: row.project || "",
        qty: row.qty ?? "",
        uom: row.uom || "",
        stock_uom: row.stock_uom || "",
        rate: row.rate ?? "",
        conversion_factor: row.conversion_factor ?? "",
        warehouse: row.warehouse || draft.set_warehouse || "",
        rejected_warehouse:
          row.rejected_warehouse || draft.rejected_warehouse || "",
        purchase_order: row.purchase_order || sourceName,
        purchase_order_item: row.purchase_order_item || "",
        pending_qty: row.qty,
      }));
      if (!catalogue.length) {
        throw new Error(t("store.receipt.purchaseOrderHasNoOutstandingItems", { po: sourceName }));
      }

      const existingKeys = new Set([
        ...docRef.current.items,
        ...available,
      ].map((row) => row.purchase_order_item || `${row.purchase_order}:${row.item_code}`));
      const additions = catalogue.filter((row) =>
        !existingKeys.has(row.purchase_order_item || `${row.purchase_order}:${row.item_code}`),
      );
      if (!additions.length) {
        throw new Error(t("store.receipt.purchaseOrderAlreadyAdded", { po: sourceName }));
      }

      const orderResult = await get(`resource/Purchase Order/${encodeURIComponent(sourceName)}`);
      const orderData = orderResult?.data;
      if (!orderData) throw new Error(t("store.receipt.purchaseOrderAddFailed"));

      setAvailable((current) => [...current, ...additions]);
      setSelectedPurchaseOrders((current) => [...current, sourceName]);
      setActivePurchaseOrder(sourceName);
      setPurchaseOrderDrafts((current) => ({ ...current, [sourceName]: draft }));
      setPurchaseOrderSourceValues((current) => ({ ...current, [sourceName]: orderData }));
      setPurchaseOrderCandidate("");
      setPurchaseOrderPickerError("");
      setPurchaseOrderPickerOpen(false);
    } catch (e) {
      setPurchaseOrderPickerError(e.message || t("store.receipt.purchaseOrderAddFailed"));
    } finally {
      setAddingPurchaseOrder(false);
    }
  };

  const allocateTruckWeight = () => {
    const current = docRef.current;
    const total = Number(Number(current.custom_truck_net_weight_kg).toFixed(3));
    const weighedRows = current.items.filter((row) => plateItems[row._rid] || row.custom_is_plate);
    const estimates = weighedRows.map((row) => estimatedLineWeight(row) || 0);
    const estimateTotal = estimates.reduce((sum, value) => sum + (value > 0 ? value : 0), 0);
    if (!(total > 0) || !weighedRows.length || !(estimateTotal > 0) || estimates.some((value) => !(value > 0))) {
      setError(t("store.receipt.truckWeightAllocationError"));
      return;
    }
    let allocated = 0;
    const updates = new Map();
    weighedRows.forEach((row, index) => {
      const weight = index === weighedRows.length - 1
        ? Number((total - allocated).toFixed(3))
        : Number((total * estimates[index] / estimateTotal).toFixed(3));
      allocated += weight;
      const variance = estimates[index] > 0 ? Math.abs((weight - estimates[index]) / estimates[index] * 100) : 0;
      updates.set(row._rid, {
        custom_weighbridge_weight_kg: weight,
        ...(row.supplier_weight_defaulted
          ? { custom_supplier_weight_kg: "", supplier_weight_defaulted: false }
          : {}),
        custom_weight_decision: variance > Number(plateConfig.weight_tolerance_pct || 0) && plateConfig.can_decide_weight
          ? "Accept Weighbridge Weight"
          : "",
      });
    });
    setDoc((previous) => ({
      ...previous,
      items: previous.items.map((row) => updates.has(row._rid)
        ? { ...row, ...updates.get(row._rid) }
        : row),
    }));
    setError("");
  };

  /** Add a catalogue line to the receipt. */
  const pickLine = (line) => {
    if (line.purchase_order) setActivePurchaseOrder(line.purchase_order);
    const rid = nextRid();
    const sourceOrder = purchaseOrderSourceValues[line.purchase_order || poName || ""];
    const sourceOrderItem = (sourceOrder?.items || []).find(
      (item) => item.name === line.purchase_order_item,
    );
    // A factor of 0 or missing is not a rate. `TEST-KG-NOS` carries 0.0 on its
    // Nos conversion row precisely because the real factor is a measurement, so
    // this must be a presence test and not a truthiness one.
    const poFactor = Number(line.conversion_factor);
    const hasPoFactor = Number.isFinite(poFactor) && poFactor > 0;
    const row = {
      ...line,
      _rid: rid,
      item_code: line.item_code,
      item_name: line.item_name || "",
      project: line.project || "",
      qty: line.qty ?? "",
      rejected_qty: "",
      uom: line.uom || "",
      stock_uom: line.stock_uom || "",
      measured_total: "",
      // The PO line's factor, which `make_purchase_receipt` already returned and
      // which `validate_with_previous_doc` never compares -- so it is free to
      // use and correct as ordered. This used to be hardcoded to 1 while the PO's
      // stock_qty was kept, leaving the row self-contradictory: the server
      // recomputes stock_qty = qty * conversion_factor, so a delivery that could
      // not be weighed booked 10 Kg instead of 10,000 Kg, silently.
      conversion_factor: poFactor,
      conversion_source: hasPoFactor
        ? "purchase_order"
        : "default",
      stock_qty: hasPoFactor ? Number(line.qty) * poFactor : line.stock_qty ?? "",
      rate: line.rate ?? "",
      warehouse: line.warehouse || docRef.current.set_warehouse || "",
      custom_rate_per_kg:
        line.custom_rate_per_kg ?? sourceOrderItem?.custom_rate_per_kg ?? "",
      custom_unit_weight_kg:
        line.custom_unit_weight_kg ?? sourceOrderItem?.custom_unit_weight_kg ?? "",
      rejected_warehouse:
        line.rejected_warehouse ||
        purchaseOrderDrafts[line.purchase_order || poName || ""]?.rejected_warehouse ||
        "",
      // Tracking fields. Empty until the user supplies them (or ERPNext generates
      // them from a series), but present on the row so an edit round-trip through
      // the server does not silently drop them.
      serial_no: "",
      batch_no: "",
      purchase_order: line.purchase_order || poName || "",
      purchase_order_item: line.purchase_order_item || "",
      rate_from_po: line.rate ?? "",
      // The supplier weight starts at the estimate and remains editable.
      custom_supplier_weight_kg: "",
      supplier_weight_defaulted: true,
      custom_weighbridge_weight_kg: "",
      custom_weight_decision: "",
      // Remembered so clearing a measured weight returns the ordered rate
      // instead of dropping the row to factor 1.
      factor_from_po: hasPoFactor ? poFactor : null,
      factor_source_po: hasPoFactor ? "purchase_order" : null,
      pending_qty: line.pending_qty,
    };
    // A partial delivery retains the source contract, including its historical UOM.
    try {
      const raw = sourceOrderItem?.custom_pricing_snapshot || line.custom_pricing_snapshot;
      const saved = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (saved?.preserve_contract) {
        const units = Number(row.qty);
        const measure = Number(saved.actual_per_unit) * units;
        row.custom_pricing_uom = saved.pricing_uom;
        row.custom_rate_per_pricing_uom = sourceOrderItem?.custom_rate_per_pricing_uom
          ?? line.custom_rate_per_pricing_uom;
        row.custom_chargeable_qty = measure;
        row.custom_pricing_snapshot = JSON.stringify({ ...saved, chargeable_qty: measure,
          calculated_chargeable_qty: saved.baseline_per_unit == null
            ? null : saved.baseline_per_unit * units });
      }
    } catch { /* Server validates persisted source contracts on save. */ }
    // A picked line is no longer offered by the picker. Dropping it from the
    // catalogue here (rather than relying on a "picked" check at render time)
    // keeps the catalogue and doc.items in step even if a row is removed again.
    setAvailable((p) =>
      p.filter(
        (l) =>
          (l.purchase_order_item || l.item_code) !==
          (line.purchase_order_item || line.item_code),
      ),
    );
    setDoc((p) => ({ ...p, items: [...p.items, row] }));
    if (row.item_code) loadUomInfo(rid, row.item_code);
    // A picked line mints a fresh `_rid`, and nothing else resolves pricing for
    // it: `loadDoc` only covers rows already on the receipt and `handleItemChange`
    // only covers an item chosen by hand. Without this the row has no entry in
    // `pricingUomByRid`, so `pricingUom` arrives empty and the line falls back to
    // the plain rate input -- PO picking being the primary flow, the per-UOM rate
    // field then never appears at all.
    if (row.item_code) loadPricingInfo(rid, row.item_code);
    if (row.item_code) {
      loadPlateStatus(rid, row.item_code).then((isPlate) => {
        if (!isPlate) return;
        const estimate = estimatedLineWeight(row);
        if (!(estimate > 0)) return;
        setDoc((previous) => ({
          ...previous,
          items: previous.items.map((current) =>
            current._rid === rid && current.supplier_weight_defaulted
              ? { ...current, custom_supplier_weight_kg: estimate }
              : current,
          ),
        }));
      });
    }
    setEditing(rid);
  };

  /** Item chosen by hand on a direct (no PO) receipt. */
  const handleItemChange = async (rid, itemCode) => {
    if (!itemCode) {
      patchById(rid, {
        item_code: "",
        item_name: "",
        uom: "",
        stock_uom: "",
        custom_is_plate: 0,
        custom_unit_weight_kg: "",
        custom_est_weight_kg: "",
        custom_supplier_weight_kg: "",
        supplier_weight_defaulted: true,
        custom_weighbridge_weight_kg: "",
        custom_weight_decision: "",
        custom_weight_per_plate_kg: "",
        custom_rate_per_kg: "",
      });
      loadPlateStatus(rid, "");
      loadPricingInfo(rid, "");
      return;
    }
    try {
      const current = docRef.current;
      const res = await get("method/erpnext.stock.get_item_details", {
        item_code: itemCode,
        doctype: "Purchase Receipt",
        company: current.company || "",
        supplier: current.supplier || "",
        currency: current.currency || "",
        conversion_rate: current.conversion_rate ?? 1,
        posting_date: current.posting_date || todayISO(),
        set_warehouse: current.set_warehouse || "",
        uom: null,
      });
      const d = res.message || res.data || {};
      const stockUom = d.stock_uom || "";

      // The UOM list arrives separately; until it does we assume the stock UOM
      // so the line stays usable, and the total field appears once the lookup
      // lands.
      patchById(rid, {
        item_code: itemCode,
        item_name: d.item_name || "",
        uom: stockUom,
        stock_uom: stockUom,
        rate: d.rate || d.last_purchase_rate || "",
        custom_unit_weight_kg: d.weight_per_unit || "",
        custom_is_plate: 0,
        custom_est_weight_kg: "",
        custom_supplier_weight_kg: "",
        supplier_weight_defaulted: true,
        custom_weighbridge_weight_kg: "",
        custom_weight_decision: "",
        custom_weight_per_plate_kg: "",
        custom_rate_per_kg: "",
        warehouse: current.set_warehouse || d.warehouse || "",
      });
      await loadUomInfo(rid, itemCode);
      await loadPricingInfo(rid, itemCode);
      const isPlate = await loadPlateStatus(rid, itemCode);
      if (isPlate) {
        // Prefill the required supplier-weight field from the estimate; keep it
        // editable so receiving staff can correct it to the supplier reading.
        setDoc((previous) => ({
          ...previous,
          items: previous.items.map((row) =>
            row._rid === rid
              ? {
                  ...row,
                  custom_is_plate: 1,
                  custom_unit_weight_kg:
                    row.custom_unit_weight_kg || d.weight_per_unit || "",
                  custom_supplier_weight_kg:
                    row.custom_supplier_weight_kg || estimatedLineWeight({
                      ...row,
                      custom_unit_weight_kg:
                        row.custom_unit_weight_kg || d.weight_per_unit || "",
                    }) || "",
                  supplier_weight_defaulted: true,
                }
              : row,
          ),
        }));
      }
    } catch (e) {
      setError(e.message || String(e));
    }
  };

  /* ================= VALIDATION ================= */

  const validate = (
    d = docRef.current,
    forSubmit = false,
    plateStatus = plateItems,
  ) => {
    const errs = {};

    if (!d.supplier)
      errs.supplier = t("store.receipt.validation.supplierRequired");
    if (!d.company) errs.company = t("store.validation.companyRequired");

    if (!d.posting_date) {
      errs.posting_date = t("store.receipt.validation.dateRequired");
    } else if (d.posting_date > todayISO()) {
      // ERPNext throws "Posting Date cannot be future date".
      errs.posting_date = t("store.receipt.validation.dateFuture");
    }

    if (!d.items.length) {
      errs.items = t("store.receipt.validation.addItem");
      setFieldErrors(errs);
      return {
        fieldErrors: errs,
        summary: t("store.receipt.validation.addItem"),
      };
    }

    // Duplicate PO lines: ERPNext throws "Duplicate row N with same ...".
    const seen = new Set();
    for (const row of d.items) {
      if (row.purchase_order_item) {
        if (seen.has(row.purchase_order_item)) {
          errs.items = t("store.receipt.validation.duplicatePoRow");
          break;
        }
        seen.add(row.purchase_order_item);
      }

      if (!row.item_code) {
        errs.items = t("store.receipt.validation.pickItem");
        break;
      }

      const info = uomInfo[row._rid];
      if (plateConfig.enabled && plateStatus[row._rid] == null) {
        errs.items = t("store.receipt.validation.plateLookupFailed");
        break;
      }
      const isPlate = plateConfig.enabled && plateStatus[row._rid] && !pricingUomByRid[row._rid];
      if (info?.failed) {
        errs.items = t("store.receipt.uomLookupFailed");
        break;
      }

      const lineErr = validateLineRow(row, info, t);
      if (lineErr) {
        errs.items = lineErr;
        break;
      }

      // Serial and batch rules. Separate from `validateLineRow` because they are
      // about TRACKING rather than arithmetic -- but they are just as fatal: a
      // serialised row whose count does not match stock_qty fails in
      // serial_batch_bundle with a message that never mentions serials.
      const serialErr = validateSerials(row, info);
      if (serialErr) {
        errs.items = t(serialErr, {
          expected: serialCount(row),
          entered: parseSerials(row.serial_no).length,
          uom: info?.stock_uom,
        });
        break;
      }

      const batchErr = validateBatch(row, info);
      if (batchErr) {
        errs.items = t(batchErr);
        break;
      }

      if (!isPlate && (row.rate === "" || row.rate === undefined || row.rate === null)) {
        errs.items = t("store.receipt.validation.rateRequired");
        break;
      }
      if (!row.warehouse) {
        errs.items = t("store.receipt.validation.warehouseRequired");
        break;
      }

      if (forSubmit && isPlate) {
        const supplierWeight = Number(row.custom_supplier_weight_kg) || 0;
        const weighbridgeWeight = Number(row.custom_weighbridge_weight_kg) || 0;
        if (!(supplierWeight > 0) && !(weighbridgeWeight > 0)) {
          errs.items = t("store.receipt.validation.plateSupplierWeightRequired");
          break;
        }
        if (!(Number(row.custom_rate_per_kg) > 0)) {
          errs.items = t("store.receipt.validation.plateRateRequired");
          break;
        }
        const estimate =
          Number(row.qty) *
          Number(
            row.custom_unit_weight_kg || row.item_weight_per_unit || row.weight_per_unit,
          );
        const measuredWeight = supplierWeight || weighbridgeWeight;
        const variance = estimate > 0
          ? Number((((measuredWeight - estimate) / estimate) * 100).toFixed(2))
          : 0;
        const outsideTolerance =
          Math.abs(variance) > Number(plateConfig.weight_tolerance_pct || 0);
        if (outsideTolerance && !row.custom_weight_decision) {
          errs.items = t("store.receipt.validation.plateDecisionRequired");
          break;
        }
        if (row.custom_weight_decision === "Accept Supplier Weight" && !(supplierWeight > 0)) {
          errs.items = t("store.receipt.validation.plateSupplierWeightRequired");
          break;
        }
        if (outsideTolerance && !plateConfig.can_decide_weight) {
          errs.items = t("store.receipt.validation.plateApproverRequired");
          break;
        }
        if (
          row.custom_weight_decision === "Accept Weighbridge Weight" &&
          !(Number(row.custom_weighbridge_weight_kg) > 0)
        ) {
          errs.items = t("store.receipt.validation.plateWeighbridgeRequired");
          break;
        }
      }
    }

    if (forSubmit && Number(d.custom_truck_net_weight_kg) > 0) {
      const weighedRows = d.items.filter((row) => plateStatus[row._rid] || row.custom_is_plate);
      const allocated = weighedRows.reduce((sum, row) => sum + (Number(row.custom_weighbridge_weight_kg) || 0), 0);
      if (!weighedRows.length || Math.abs(allocated - Number(d.custom_truck_net_weight_kg)) > 0.002) {
        errs.items = t("store.receipt.truckWeightAllocationMismatch");
      }
    }

    const list = Object.values(errs);
    setFieldErrors(errs);
    return {
      fieldErrors: errs,
      summary: list.length > 1 ? t("common.fixErrors") : list[0] || "",
    };
  };

  /* ================= SAVE / SUBMIT ================= */

  const handleSave = async () => {
    const current = docRef.current;
    if (taxDefaultsLoading && !taxesTouched) {
      setError(t("store.receipt.taxes.defaultsLoading"));
      return;
    }
    if (current.currency && (!Number.isFinite(Number(current.conversion_rate)) || !(Number(current.conversion_rate) > 0))) {
      setError(t("store.receipt.taxes.exchangeRateRequired"));
      return;
    }
    const creatingFromPurchaseOrders = !isEdit && hasPurchaseOrders;
    if (creatingFromPurchaseOrders) {
      const selectionErrors = {};
      if (!current.items.length) {
        selectionErrors.items = t("store.receipt.validation.addItem");
      }
      for (const row of current.items) {
        const qty = Number(row.qty);
        const pending = Number(row.pending_qty);
        if (!row.purchase_order || !row.purchase_order_item) {
          selectionErrors.items = t("store.receipt.validation.pickItem");
          break;
        }
        if (!Number.isFinite(qty) || qty <= 0 || qty > pending) {
          selectionErrors.items = t("store.receipt.receivedQtyMustBeWithinPending", { pending, uom: row.uom });
          break;
        }
      }
      setFieldErrors(selectionErrors);
      if (Object.keys(selectionErrors).length) {
        setError(Object.values(selectionErrors)[0]);
        return;
      }
    }
    let checkedPlateItems = plateItems;
    if (!creatingFromPurchaseOrders && plateConfig.enabled) {
      const statusRows = await Promise.all(
        current.items.map(async (row) => [
          row._rid,
          await loadPlateStatus(row._rid, row.item_code),
        ]),
      );
      checkedPlateItems = {
        ...plateItems,
        ...Object.fromEntries(statusRows),
      };
    }
    if (!creatingFromPurchaseOrders) {
      const result = validate(current, false, checkedPlateItems);
      if (Object.keys(result.fieldErrors).length) {
        setError(result.summary);
        requestAnimationFrame(() => focusFirstError(result.fieldErrors));
        return;
      }
    }

    try {
      setLoading(true);
      setError("");
      const res = await saveDocument({
        doctype: "Purchase Receipt",
        name: isEdit ? name : undefined,
        doc: toSavePayload(current),
        initialAttachment: isEdit ? undefined : initialAttachment,
      });
      navigate(`/store/purchase-receipt/${res.data.name}`);
    } catch (e) {
      if (e?.savedDocName) {
        setCreatedReceipts((currentReceipts) => [
          ...currentReceipts,
          { name: e.savedDocName, purchaseOrder: "" },
        ]);
      }
      if (e?.savedDocName && !creatingFromPurchaseOrders) {
        setError(e.message || t("attachments.uploadFailed"));
        navigate(`/store/purchase-receipt/${encodeURIComponent(e.savedDocName)}`);
        return;
      }
      setError(e.message || t("common.saveFailed"));
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    try {
      setDeleting(true);
      await deleteDocument({ doctype: "Purchase Receipt", name });
      navigate("/store/purchase-receipt");
    } catch (e) {
      setError(e.message || t("common.deleteFailed"));
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const handleSubmit = async () => {
    // Attach first, submit second. The dialog's Submit button closes AND
    // submits; Cancel (or the X) returns to the draft untouched. The old
    // footer's Done only CLOSED the dialog, so the flow looped: Submit ->
    // dialog -> Done -> draft -> Submit -> dialog ...
    if (isEdit && !doc?.docstatus) {
      setAttachForSubmit(true);
      setShowAttach(true);
      return;
    }
    submitNow();
  };

  const startQualityInspection = (row) => {
    const params = new URLSearchParams({
      item_code: row.item_code,
      inspection_type: "Incoming",
      reference_type: "Purchase Receipt",
      reference_name: name,
    });
    const serials = row.tracking_serials?.length
      ? row.tracking_serials
      : [...new Set(String(row.serial_no || "").split(/[\n,]/).map((value) => value.trim()).filter(Boolean))];
    const batches = row.tracking_batches?.length
      ? row.tracking_batches
      : row.batch_no ? [row.batch_no] : [];
    if (serials.length === 1) params.set("item_serial_no", serials[0]);
    if (!serials.length && batches.length === 1) params.set("batch_no", batches[0]);
    navigate(`/quality/inspection/new?${params.toString()}`);
  };

  const closeAttach = () => {
    setShowAttach(false);
    setAttachForSubmit(false);
  };

  const submitNow = async () => {
    const current = docRef.current;
    let checkedPlateItems = plateItems;
    if (plateConfig.enabled) {
      const statusRows = await Promise.all(
        current.items.map(async (row) => [
          row._rid,
          await loadPlateStatus(row._rid, row.item_code),
        ]),
      );
      checkedPlateItems = {
        ...plateItems,
        ...Object.fromEntries(statusRows),
      };
    }
    const result = validate(current, true, checkedPlateItems);
    if (Object.keys(result.fieldErrors).length) {
      setError(result.summary);
      requestAnimationFrame(() => focusFirstError(result.fieldErrors));
      return;
    }
    try {
      setLoading(true);
      await submitDocument({ doctype: "Purchase Receipt", name });
      loadDoc();
    } catch (e) {
      setError(e.message || t("common.submitFailed"));
    } finally {
      setLoading(false);
    }
  };

  const printItemLabels = async () => {
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setError(t("store.receipt.labelPopupBlocked"));
      return;
    }

    printWindow.document.write(`<p style="font:16px sans-serif;padding:24px">${escapeHtml(t("store.receipt.preparingLabels"))}</p>`);
    setPrintingLabels(true);
    try {
      const response = await get("method/erpnext_ui.api.get_purchase_receipt_item_labels", { name });
      const labels = response?.message?.labels || [];
      if (!labels.length) throw new Error(t("store.receipt.noItemsForLabels"));

      const labelMarkup = labels.map((label) => `
        <article class="label">
          <div class="content">
            <strong class="item-code">${escapeHtml(label.item_code)}</strong>
            <div class="item-name">${escapeHtml(label.item_name)}</div>
            <div><b>${escapeHtml(t("store.receipt.supplier"))}:</b> ${escapeHtml(label.supplier_name || label.supplier)}</div>
            <div><b>${escapeHtml(t("store.receipt.receiptLabel"))}:</b> ${escapeHtml(label.purchase_receipt)}</div>
            <div><b>${escapeHtml(t("store.receipt.quantityLabel"))}:</b> ${escapeHtml(label.qty)} ${escapeHtml(label.uom)}</div>
            ${label.unit_count > 1 ? `<div><b>${escapeHtml(t("store.receipt.labelUnit"))}:</b> ${escapeHtml(label.unit_index)} / ${escapeHtml(label.unit_count)}</div>` : ""}
            ${label.batch_number ? `<div class="tracking"><b>${escapeHtml(t("store.receipt.batchNumberLabel"))}:</b> ${escapeHtml(label.batch_number)}</div>` : ""}
            ${label.serial_number ? `<div class="tracking"><b>${escapeHtml(t("store.receipt.serialNumberLabel"))}:</b> ${escapeHtml(label.serial_number)}</div>` : ""}
          </div>
          <img class="qr" src="data:image/svg+xml;base64,${label.qr_svg_base64}" alt="QR ${escapeHtml(label.item_code)}" />
        </article>`).join("");

      printWindow.document.open();
      printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(t("store.receipt.itemLabelsTitle", { name }))}</title>
        <style>
          @page { size: A4; margin: 8mm; }
          * { box-sizing: border-box; }
          body { margin: 0; color: #111; font: 9pt Arial, sans-serif; }
          .labels { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4mm; }
          .label { display: flex; align-items: center; gap: 3mm; width: 94mm; min-height: 55mm; padding: 3mm; border: 1px solid #888; break-inside: avoid; overflow: hidden; }
          .content { min-width: 0; flex: 1; overflow-wrap: anywhere; }
          .item-code { display: block; font-size: 12pt; }
          .item-name { margin: 1mm 0 2mm; font-size: 10pt; }
          .tracking { margin-top: 1mm; font-size: 7.5pt; }
          .qr { width: 34mm; height: 34mm; object-fit: contain; }
          @media screen { body { padding: 8mm; background: #eee; } .label { background: white; } }
          @media print { .labels { gap: 3mm; } }
        </style></head><body><main class="labels">${labelMarkup}</main>
        <script>window.addEventListener("load", () => setTimeout(() => window.print(), 300));</script>
        </body></html>`);
      printWindow.document.close();
    } catch (e) {
      printWindow.close();
      setError(e.message || t("store.receipt.labelPrintFailed"));
    } finally {
      setPrintingLabels(false);
    }
  };

  /* ================= HEADER ================= */

  useEffect(() => {
    setHeader({
      title: isEdit ? name : t("store.receipt.newTitle"),
      subtitle: isEdit && !loading
        ? `${t("common.status")}: ${doc.status || t(doc.docstatus === 2 ? "common.cancelled" : doc.docstatus === 1 ? "common.submitted" : "common.draft")}`
        : t("store.receipt.subtitle"),
      breadcrumbs: [
        { label: t("common.home"), path: "/" },
        { label: t("nav.store"), path: "/store" },
        { label: t("store.receipt.title"), path: "/store/purchase-receipt" },
        { label: isEdit ? name : t("common.new") },
      ],
      actions: createdReceipts.length
        ? [{
            label: t("store.receipt.backToReceipts"),
            variant: "btn-outline-primary",
            onClick: () => navigate("/store/purchase-receipt"),
          }]
        : [
        !doc.docstatus && {
          label: loading ? t("common.saving") : t("common.save"),
          variant: "btn-success",
          onClick: handleSave,
        },
        isEdit &&
          doc.docstatus === 0 && {
            label: t("common.submit"),
            variant: "btn-primary",
            onClick: handleSubmit,
          },
        // Attach is available on any SAVED receipt, draft or submitted: the
        // dialog used to be reachable only mid-Submit, so a receipt opened to
        // check its weighbridge photos had no way to see them. Submitted too,
        // because the photo usually arrives with the goods -- the server's
        // `_require_write` (the same check Frappe's own private-File gate uses)
        // is the boundary, not this button.
        isEdit && {
          label: t("attachments.open"),
          variant: "btn-outline-primary",
          onClick: () => {
            setAttachForSubmit(false);
            setShowAttach(true);
          },
        },
        isEdit && {
          label: t("common.print"),
          variant: "btn-outline-primary",
          icon: Printer,
          onClick: () => navigate(`/store/print/${encodeURIComponent("Purchase Receipt")}/${encodeURIComponent(name)}`),
        },
        isEdit && doc.items?.length > 0 && {
          label: printingLabels ? t("store.receipt.preparingLabels") : t("store.receipt.printItemLabels"),
          variant: "btn-outline-primary",
          icon: QrCode,
          onClick: printItemLabels,
        },
        !isEdit && {
          label: t("attachments.open"),
          variant: "btn-outline-primary",
          onClick: () => setShowAttach(true),
        },
        isEdit && doc.docstatus === 0 && {
          label: t("common.delete"),
          variant: "btn-destructive",
          onClick: () => setConfirmDelete(true),
        },
      ].filter(Boolean),
    });

    return () => setHeader({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEdit, name, doc.docstatus, doc.status, doc.items?.length, loading, initialAttachment, printingLabels, createdReceipts.length, taxDefaultsLoading, taxesTouched]);

  /* ================= MOUNT ================= */

  useEffect(() => {
    let cancelled = false;

    (async () => {
      loadRatePolicy();
      await loadPlateConfig();
      if (isEdit) {
        await loadDoc();
        return;
      }

      setLoading(true);
      try {
        if (poName) {
          // ERPNext's own mapper: validates the PO is submitted, maps supplier /
          // currency / warehouses / taxes, and prefills each line with the
          // outstanding qty, its conversion factor and rate. Its map condition
          // already excludes fully-received lines, so the result IS the
          // outstanding catalogue.
          const res = await get(
            "method/erpnext.buying.doctype.purchase_order.purchase_order.make_purchase_receipt",
            { source_name: poName },
          );
          const draft = Array.isArray(res.message)
            ? res.message[0]
            : res.message;
          if (!draft || cancelled) return;

          const orderResult = await get(`resource/Purchase Order/${encodeURIComponent(poName)}`);
          if (!orderResult?.data || cancelled) return;

          const catalogue = (draft.items || []).map((r) => ({
            ...r,
            item_code: r.item_code,
            item_name: r.item_name,
            project: r.project || "",
            qty: r.qty ?? "",
            uom: r.uom || "",
            stock_uom: r.stock_uom || "",
            rate: r.rate ?? "",
            // The mapper returns this and the form discarded it, which is how the
            // row ended up with the PO's stock_qty and a factor of 1.
            conversion_factor: r.conversion_factor ?? "",
            warehouse: r.warehouse || draft.set_warehouse || "",
            rejected_warehouse: r.rejected_warehouse || draft.rejected_warehouse || "",
            purchase_order: r.purchase_order || poName,
            purchase_order_item: r.purchase_order_item || "",
            pending_qty: r.qty,
          }));

          setAvailable(catalogue);
          setSelectedPurchaseOrders([poName]);
          setActivePurchaseOrder(poName);
          setPurchaseOrderDrafts({ [poName]: draft });
          setPurchaseOrderSourceValues({ [poName]: orderResult.data });

          setDoc({
            ...draft,
            taxes: [],
            taxes_and_charges: "",
            posting_date: draft.posting_date || todayISO(),
            items: [],
            docstatus: 0,
          });

          if (!catalogue.length) {
            setError(t("store.receipt.nothingOutstanding", { po: poName }));
          }
        } else {
          await autoCompany();
        }
      } catch (e) {
        setError(e.message || String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ================= UI ================= */

  if (loading && rows.length === 0 && !isEdit && !poName) {
    return null;
  }

  const editingRow = editing
    ? rows.find((r) => r._rid === editing) || null
    : null;
  const pickedKeys = rows.map((r) => r.purchase_order_item || r.item_code);
  const outstanding = hasPurchaseOrders ? available.length : null;
  const financialPreview = doc.docstatus ? doc : taxPreview?.payloadKey === JSON.stringify(toSavePayload(doc)) ? taxPreview.result : null;
  const totalsPending = rows.length > 0 && (taxPreviewLoading || (taxDefaultsLoading && !taxesTouched));
  const formatMoney = (value, currency = doc.currency) => {
    if (value == null || !Number.isFinite(Number(value))) return "—";
    try { return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(Number(value)); }
    catch { return `${currency || ""} ${Number(value).toLocaleString()}`; }
  };
  const foreignCurrency = Boolean(doc.currency && companyCurrency && doc.currency !== companyCurrency);


  const openCreatedReceipt = (receiptName) => {
    // The multi-receipt success panel and the detail route render this same
    // component. Clear the success state before navigating so it does not mask
    // the newly selected receipt after React Router reuses the component.
    setCreatedReceipts([]);
    navigate(`/store/purchase-receipt/${encodeURIComponent(receiptName)}`);
  };

  if (createdReceipts.length) {
    return (
      <section className={`mx-auto flex w-full flex-col gap-4 px-4 pb-6 sm:px-6 ${CONTAINER_TIER.read}`}>
        <div>
          <h1 className="text-xl font-semibold">{t("store.receipt.createdReceiptsTitle")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("store.receipt.createdReceiptsHint")}</p>
          {error ? <p role="alert" className="mt-3 rounded border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p> : null}
        </div>
        <ul className="flex flex-col gap-2">
          {createdReceipts.map((receipt) => (
            <li key={receipt.name} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
              <div>
                <p className="font-medium">{receipt.name}</p>
                {receipt.purchaseOrder ? <p className="text-xs text-muted-foreground">{t("store.receipt.receiptForPurchaseOrder", { po: receipt.purchaseOrder })}</p> : null}
              </div>
              <Button variant="outline" onClick={() => openCreatedReceipt(receipt.name)}>
                {t("store.receipt.openReceipt")}
              </Button>
            </li>
          ))}
        </ul>
        <div>
          <Button onClick={() => navigate("/store/purchase-receipt")}>{t("store.receipt.backToReceipts")}</Button>
        </div>
      </section>
    );
  }

  return (
    <div className="flex w-full flex-col gap-3">
      <RequiredAttachmentDialog
        show={!isEdit && showAttach}
        onClose={() => setShowAttach(false)}
        doctype="Purchase Receipt"
        value={initialAttachment}
        onChange={setInitialAttachment}
        disabled={loading}
        events={["save", "submit"]}
      />
      {/* Attach step. In the Submit flow the footer is Cancel + Submit, so a
          device with no camera is never trapped -- Submit with zero files is
          the escape hatch. Opened from the header Attach action the footer is
          a single Done: browsing files must not be able to submit anything. */}
      <AttachDialog
        show={isEdit && showAttach}
        doctype="Purchase Receipt"
        docname={name}
        readOnly={Boolean(doc.docstatus)}
        onClose={closeAttach}
        onSubmit={
          attachForSubmit
            ? () => {
                closeAttach();
                submitNow();
              }
            : undefined
        }
      />

      <ConfirmDialog
        open={confirmDelete}
        loading={deleting}
        title={t("store.receipt.deleteDraftTitle")}
        message={t("common.deleteConfirm", { name })}
        onCancel={() => { if (!deleting) setConfirmDelete(false); }}
        onConfirm={handleDelete}
      />
      <AppModal
        show={Boolean(serialDetails)}
        onClose={() => setSerialDetails(null)}
        title={`${t("store.receipt.serialNumberLabel")} · ${serialDetails?.itemCode || ""}`}
        width="md"
        footer={<Button type="button" variant="outline" onClick={() => setSerialDetails(null)}>{t("common.close")}</Button>}
      >
        <ul className="divide-y divide-border" aria-label={t("store.receipt.serialNumberLabel")}>
          {(serialDetails?.serials || []).map((serial, index) => <li key={`${index}-${serial}`} className="break-all px-1 py-2 text-sm">{serial}</li>)}
        </ul>
      </AppModal>
      <AppModal
        show={purchaseOrderPickerOpen}
        onClose={() => {
          if (!addingPurchaseOrder) {
            setPurchaseOrderPickerOpen(false);
            setPurchaseOrderPickerError("");
          }
        }}
        title={t("store.receipt.purchaseOrderPickerTitle")}
        width="md"
        bodyClassName="px-6 py-5 sm:px-8 sm:py-6"
        footer={(
          <>
            <Button type="button" variant="outline" disabled={addingPurchaseOrder} onClick={() => { setPurchaseOrderPickerOpen(false); setPurchaseOrderPickerError(""); }}>
              {t("common.cancel")}
            </Button>
            <Button type="button" disabled={!purchaseOrderCandidate || addingPurchaseOrder} onClick={addPurchaseOrder}>
              {addingPurchaseOrder ? t("store.receipt.addingPurchaseOrder") : t("store.receipt.addPurchaseOrder")}
            </Button>
          </>
        )}
      >
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">{t("store.receipt.purchaseOrderPickerHint")}</p>
          {purchaseOrderPickerError ? (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {purchaseOrderPickerError}
            </p>
          ) : null}
          <FormField label={t("store.receipt.purchaseOrder")} required>
            <LinkField
              doctype="Purchase Order"
              value={purchaseOrderCandidate}
              onChange={(value) => { setPurchaseOrderCandidate(value); setPurchaseOrderPickerError(""); }}
              placeholder={t("store.receipt.purchaseOrderPickerPlaceholder")}
              filters={{
                supplier: doc.supplier,
                docstatus: 1,
                // Match the receipt queue: only submitted POs whose ERPNext
                // status still indicates unreceived items are selectable.
                status: ["in", ["To Receive and Bill", "To Receive"]],
              }}
              disabled={addingPurchaseOrder}
            />
          </FormField>
        </div>
      </AppModal>
      <FormErrorSummary summary={error} fieldErrors={fieldErrors} />

      {hasPurchaseOrders ? (
        <section className="flex flex-wrap items-center gap-x-3 gap-y-2 bg-card px-3 py-2 ring-1 ring-foreground/10">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-sm" title={t("store.receipt.lockedFromPo")}>
            <Lock className="size-4 shrink-0 text-muted-foreground" />
            <span className="font-medium">{t("store.receipt.purchaseOrdersInReceipt")}</span>
            {selectedPurchaseOrders.map((po) => (
              <span key={po} className="rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground">{po}</span>
            ))}
          </div>
          {!isEdit && !doc.docstatus ? (
            <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={() => { setPurchaseOrderCandidate(""); setPurchaseOrderPickerError(""); setPurchaseOrderPickerOpen(true); }}>
              <Plus /> {t("store.receipt.addPurchaseOrder")}
            </Button>
          ) : null}
        </section>
      ) : null}

      {/* HEADER */}
      {!hasPurchaseOrders ? <FormSection
        title={t("store.form.basics")}
        icon={ClipboardList}
        contentClassName="grid grid-cols-1 gap-3 md:grid-cols-4"
      >
        <FormField
          label={t("store.receipt.supplier")}
          required
          name="supplier"
          error={fieldErrors.supplier}
        >
          <LinkField
            doctype="Supplier"
            value={doc.supplier}
            onChange={(v) => setDoc((p) => ({ ...p, supplier: v || "" }))}
            disabled={hasPurchaseOrders || isEdit || !!doc.docstatus}
          />
        </FormField>

        <FormField
          label={t("store.form.company")}
          required
          name="company"
          error={fieldErrors.company}
        >
          <Input value={doc.company} disabled />
        </FormField>

        <FormField
          label={t("store.receipt.postingDate")}
          required
          name="posting_date"
          error={fieldErrors.posting_date}
        >
          <Input
            type="date"
            value={doc.posting_date}
            disabled={!!doc.docstatus}
            onChange={(e) => setDoc({ ...doc, posting_date: e.target.value })}
          />
        </FormField>

        <FormField
          label={t("store.receipt.acceptedWarehouse")}
          name="set_warehouse"
        >
          <LinkField
            doctype="Warehouse"
            value={doc.set_warehouse}
            disabled={!!doc.docstatus}
            filters={{ company: doc.company, is_group: 0 }}
            onChange={(v) => {
              setDoc((p) => ({
                ...p,
                set_warehouse: v || "",
                // One warehouse for the whole receipt: propagating it here is
                // what stops each row needing its own.
                items: p.items.map((r) =>
                  r.warehouse ? { ...r, warehouse: v || "" } : r,
                ),
              }));
            }}
          />
        </FormField>
        {plateConfig.enabled ? (
          <FormField label={t("store.receipt.truckNetWeight")} hint={t("store.receipt.truckNetWeightHint")}>
            <div className="flex gap-2">
              <Input
                type="number"
                min="0"
                step="any"
                value={doc.custom_truck_net_weight_kg ?? ""}
                disabled={!!doc.docstatus}
                onChange={(e) => setDoc((previous) => ({ ...previous, custom_truck_net_weight_kg: e.target.value }))}
              />
              <Button type="button" variant="outline" onClick={allocateTruckWeight} disabled={!!doc.docstatus || !rows.length}>
                {t("store.receipt.allocateTruckWeight")}
              </Button>
            </div>
          </FormField>
        ) : null}
      </FormSection> : null}

      <FormSection
        title={t("store.receipt.transportDetails")}
        icon={Truck}
        collapsible
        defaultOpen={false}
        contentClassName="grid grid-cols-1 gap-3 md:grid-cols-2"
      >
        <FormField label={t("store.receipt.deliveryChallanNo")} name="supplier_delivery_note">
          <Input
            value={doc.supplier_delivery_note || ""}
            disabled={!!doc.docstatus}
            onChange={(e) => setDoc((p) => ({ ...p, supplier_delivery_note: e.target.value }))}
          />
        </FormField>
        <FormField label={t("store.receipt.transporterName")} name="transporter_name">
          <Input
            value={doc.transporter_name || ""}
            disabled={!!doc.docstatus}
            onChange={(e) => setDoc((p) => ({ ...p, transporter_name: e.target.value }))}
          />
        </FormField>
        <FormField label={t("store.receipt.vehicleNumber")} name="lr_no">
          <Input
            value={doc.lr_no || ""}
            disabled={!!doc.docstatus}
            onChange={(e) => setDoc((p) => ({ ...p, lr_no: e.target.value }))}
          />
        </FormField>
        <FormField
          label={t("store.receipt.invoiceDriverRemarks")}
          name="remarks"
          hint={t("store.receipt.invoiceDriverRemarksHint")}
        >
          <Textarea
            value={doc.remarks || ""}
            disabled={!!doc.docstatus}
            rows={3}
            onChange={(e) => setDoc((p) => ({ ...p, remarks: e.target.value }))}
          />
        </FormField>
      </FormSection>

      <FormSection
        title={t("store.receipt.addedLines")}
        icon={ClipboardList}
        action={(
          <div className="flex flex-wrap items-center gap-2">
            <ReceiptTaxes
              doc={doc}
              error={taxPreviewError || taxDefaultsError}
              automaticTaxRows={automaticTaxRows}
              onDiscountChange={(patch) => setDoc((previous) => ({ ...previous, ...patch }))}
              onChange={(taxes) => {
                setTaxesTouched(true);
                setTaxPreview(null);
                setDoc((previous) => ({ ...previous, taxes_and_charges: "", taxes }));
              }}
            />
            {!doc.docstatus ? (
              hasPurchaseOrders && !isEdit ? (
                <Button type="button" size="sm" variant="outline" onClick={() => setPickerOpen(true)}><Plus />{t("store.receipt.addFromPo")}</Button>
              ) : (
                <Button type="button" size="sm" variant="outline" onClick={addFreeRow}><Plus />{t("store.getItems.addItem")}</Button>
              )
            ) : null}
          </div>
        )}
      >
        {hasPurchaseOrders && rows.length + (outstanding || 0) > 0 ? (
          <p className="mb-2 text-xs text-muted-foreground">{t("store.receipt.progress", { picked: rows.length, total: rows.length + (outstanding || 0) })}</p>
        ) : null}
        <FormField name="items" error={fieldErrors.items} className={fieldErrors.items ? "" : "sr-only"}>
          <span className="sr-only">{t("store.receipt.items")}</span>
        </FormField>
        {companyCurrencyError ? <p role="alert" className="mb-2 text-xs text-destructive">{t("store.receipt.taxes.companyCurrencyError")}</p> : null}
        {doc.currency && (foreignCurrency || !companyCurrency) ? (
          <div className="mb-3 flex flex-wrap items-end gap-3 text-sm">
            <FormField label={t("store.receipt.taxes.exchangeRate", { from: doc.currency, to: companyCurrency || "—" })}>
              <Input type="number" min="0" step="any" className="h-8 w-40" value={doc.conversion_rate ?? ""} disabled={!!doc.docstatus} onChange={(e) => setDoc((previous) => ({ ...previous, conversion_rate: e.target.value }))} />
            </FormField>
          </div>
        ) : null}
        {/* Keyboard-scrollable at `lg`+ as belt and braces: a user on a large
            font can still push the intrinsic width past the container, and
            `ChildTable/index.jsx:357` sets the same three attributes. */}
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("store.receipt.items")}>
          <table className={`w-full text-sm ${RECEIPT_TABLE_REFLOW}`}>
            <thead className="border-b border-border text-xs text-muted-foreground">
              <tr><th scope="col" className="py-2 text-start font-medium">{t("store.receipt.taxes.itemOrCharge")}</th><th scope="col" className="px-3 py-2 text-end font-medium">{t("store.receipt.taxes.quantity")}</th><th scope="col" className="px-3 py-2 text-end font-medium">{t("store.receipt.taxes.chargeableColumn")}</th><th scope="col" className="px-3 py-2 text-end font-medium">{unitLabel}</th><th scope="col" className="px-3 py-2 text-end font-medium">{t("store.receipt.rate")}</th><th scope="col" className="px-3 py-2 text-end font-medium">{t("store.receipt.taxes.amount")}</th><th scope="col" className="w-24"><span className="sr-only">{t("store.receipt.taxes.actions")}</span></th></tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {!rows.length ? <tr><td colSpan={7} className="py-3 text-muted-foreground"><span className="flex items-center gap-2"><Info className="size-3.5" />{t("store.receipt.noLinesYet")}</span></td></tr> : null}
              {rows.map((row, index) => {
                const serials = row.tracking_serials?.length ? row.tracking_serials : String(row.serial_no || "").split(/[\n,]/).map((value) => value.trim()).filter(Boolean);
                const batches = row.tracking_batches?.length ? row.tracking_batches : row.batch_no ? [row.batch_no] : [];
                const calculated = financialPreview?.items?.[index];
                const chargeable = financialPreview ? receiptChargeable(row, calculated) : null;
                const pricingUnit = row.custom_pricing_uom || chargeable?.unit;
                // Standard rate is per received unit and cannot stand in for a weight rate.
                const unit = pricingUnit || (row.custom_rate_per_kg ? "Kg" : row.uom);
                const unitRate = pricingUnit ? row.custom_rate_per_pricing_uom : row.custom_rate_per_kg || row.rate;
                const variance = chargeable ? receiptChargeableVariance(row, calculated) : null;
                const itemError = uomErrors[row._rid];
                return (
                  <tr key={row._rid} data-receipt-item={row.name || undefined} className={trackingItemRow === row.name ? "bg-primary/5" : ""}>
                    <td className="py-2 pe-2 align-top">
                      <div className="font-medium">{row.item_name || row.item_code || t("store.receipt.validation.pickItem")} <span className="block break-words font-normal text-muted-foreground">{titles.links === links ? titles.names?.[index] || "—" : "—"}</span></div>
                      <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                        {row.purchase_order ? <span>{row.purchase_order}</span> : null}
                        {batches.length ? <span>{t("store.receipt.batchNumberLabel")}: {batches.join(", ")}</span> : null}
                        {serials.length > 1 ? <button type="button" className="text-primary hover:underline" onClick={() => setSerialDetails({ itemCode: row.item_code, serials })}>{t("store.receipt.viewSerialNumbers", { count: serials.length })}</button> : serials.length === 1 ? <span>{t("store.receipt.serialNumberLabel")}: {serials[0]}</span> : null}
                        {!hasPurchaseOrders && needsMeasuredTotal(uomInfo[row._rid], row.uom) && row.stock_qty != null && row.stock_qty !== "" ? <span>{row.stock_qty} {row.stock_uom}</span> : null}
                        {!hasPurchaseOrders && row.warehouse ? <span>{row.warehouse}</span> : null}
                        {!hasPurchaseOrders && row.custom_supplier_weight_kg ? <span>{t("store.receipt.supplierWeight")}: {row.custom_supplier_weight_kg} Kg</span> : null}
                        {!hasPurchaseOrders && row.custom_est_weight_kg ? <span>{t("store.receipt.estimatedWeight")}: {row.custom_est_weight_kg} Kg</span> : null}
                        {!hasPurchaseOrders && row.custom_billable_weight_kg ? <span>{t("store.receipt.acceptedWeight")}: {row.custom_billable_weight_kg} Kg</span> : null}
                        {!hasPurchaseOrders && row.custom_weighbridge_weight_kg ? <span>{t("store.receipt.weighbridgeWeight")}: {row.custom_weighbridge_weight_kg} Kg</span> : null}
                        {!hasPurchaseOrders && row.custom_rate_per_kg ? <span>{t("store.receipt.ratePerKg")}: {row.custom_rate_per_kg}</span> : null}
                      </div>
                      {itemError ? <p className="text-xs text-destructive">{itemError}</p> : null}
                    </td>
                    {/* data-label is what the stacked layout below `lg`
                        prints in place of the hidden column header. */}
                    <td data-label={t("store.receipt.taxes.quantity")} className="px-3 py-2 text-end align-top whitespace-nowrap">{row.qty} {row.uom}</td>
                    <td data-label={t("store.receipt.taxes.chargeableColumn")} className="px-3 py-2 text-end align-top tabular-nums whitespace-nowrap">
                      {chargeable ? `${chargeable.quantity} ${chargeable.unit}` : "—"}
                      {variance ? <div className="text-xs font-normal text-muted-foreground">{t("store.receipt.taxes.chargeableVariance")}: {variance.difference > 0 ? "+" : ""}{variance.difference.toLocaleString(undefined, { maximumFractionDigits: 6 })} {chargeable.unit}{variance.percent != null ? ` (${variance.percent > 0 ? "+" : ""}${variance.percent.toFixed(2)}%)` : ""}</div> : null}
                    </td>
                    <td data-label={unitLabel} className="px-3 py-2 text-end align-top tabular-nums">
                      {unit && unitRate != null && unitRate !== "" ? `${formatMoney(unitRate)} / ${unit}` : "—"}
                    </td>
                    <td data-label={t("store.receipt.rate")} className="px-3 py-2 text-end align-top tabular-nums whitespace-nowrap">{formatMoney(calculated?.rate)}</td>
                    <td data-label={t("store.receipt.taxes.amount")} className="px-3 py-2 text-end align-top tabular-nums whitespace-nowrap">{formatMoney(calculated?.amount)}</td>
                    <td className="py-1 text-end align-top"><div className="flex justify-end">
                      {!doc.docstatus ? <><Button type="button" variant="ghost" size="sm" aria-label={t("store.receipt.editLine")} onClick={() => { setEditing(row._rid); if (hasPurchaseOrders && !isEdit) { setActivePurchaseOrder(row.purchase_order || activePurchaseOrder); setPickerOpen(true); } }}><Pencil className="size-3.5" /></Button><Button type="button" variant="ghost" size="sm" aria-label={t("common.delete")} onClick={() => removeRow(row._rid)}><Trash2 className="size-3.5 text-destructive" /></Button></> : null}
                      {isEdit && !inspectionsLoading && requiresPurchaseInspection(uomInfo[row._rid], row.item_code) ? inspectionLoadError || row.tracking_load_error ? <span role="alert" className="text-xs text-destructive">{t("store.receipt.inspectionStatusUnavailable")}</span> : isReceiptRowInspected(row, submittedInspections) ? <span className="text-xs text-success">{t("store.receipt.qualityInspectionComplete")}</span> : <Button type="button" variant="outline" size="sm" onClick={() => startQualityInspection(row)} aria-label={t("store.receipt.attemptQualityInspection", { item: row.item_code })}><ClipboardCheck className="size-3.5" />{t("store.receipt.attemptQualityInspection")}</Button> : null}
                    </div></td>
                  </tr>
                );
              })}
              {(doc.taxes || []).map((tax, index) => {
                const calculated = financialPreview?.taxes?.[index];
                const rate = tax.charge_type === "Actual" ? "—" : tax.charge_type === "On Item Quantity" ? String(tax.rate ?? "—") : `${tax.rate ?? 0}%`;
                const amount = calculated?.tax_amount_after_discount_amount ?? calculated?.tax_amount;
                return <tr key={tax.name || index}>
                  <td className="py-2 pe-2"><span>{tax.description || tax.account_head || t("store.receipt.taxes.title")}</span>{tax.category === "Valuation" ? <span className="ms-2 text-xs text-muted-foreground">{t("store.receipt.taxes.categories.Valuation")}</span> : null}{Number(tax.included_in_print_rate) ? <span className="ms-2 text-xs text-muted-foreground">{t("store.receipt.taxes.included")}</span> : null}</td>
                  <td /><td /><td /><td data-label={t("store.receipt.rate")} className="px-3 py-2 text-end tabular-nums">{rate}</td><td data-label={t("store.receipt.taxes.amount")} className="px-3 py-2 text-end tabular-nums whitespace-nowrap">{formatMoney(tax.add_deduct_tax === "Deduct" && amount != null ? -Math.abs(Number(amount)) : amount)}</td><td />
                </tr>;
              })}
              {Number(financialPreview?.discount_amount) > 0 ? <tr><td className="py-2">{t("store.receipt.taxes.discountAmount")}</td><td /><td /><td /><td /><td className="px-3 py-2 text-end tabular-nums">−{formatMoney(financialPreview.discount_amount)}</td><td /></tr> : null}
            </tbody>
            <tfoot className="border-t border-border font-semibold">
              <tr><th scope="row" colSpan={5} className="py-3 text-end">{t("store.receipt.taxes.grandTotal")}</th><td className="px-3 py-3 text-end tabular-nums whitespace-nowrap" aria-live="polite">{totalsPending ? "…" : formatMoney(financialPreview?.grand_total)}</td><td /></tr>
              {!Number(doc.disable_rounded_total) && financialPreview?.rounded_total != null && Number(financialPreview.rounded_total) !== Number(financialPreview.grand_total) ? <tr><th scope="row" colSpan={5} className="pb-2 text-end">{t("store.receipt.taxes.roundedTotal")}</th><td className="px-3 pb-2 text-end tabular-nums">{formatMoney(financialPreview.rounded_total)}</td><td /></tr> : null}
              {foreignCurrency ? <tr><th scope="row" colSpan={5} className="pb-2 text-end text-xs text-muted-foreground">{t("store.receipt.taxes.companyTotal", { currency: companyCurrency })}</th><td className="px-3 pb-2 text-end tabular-nums">{formatMoney(financialPreview?.base_grand_total, companyCurrency)}</td><td /></tr> : null}
            </tfoot>
          </table>
        </div>
        {taxPreviewError || taxDefaultsError ? <p role="alert" className="mt-2 text-xs text-destructive">{t("store.receipt.taxes.unavailable")}: {taxPreviewError || taxDefaultsError}</p> : null}
        {!doc.docstatus ? <p className="mt-2 text-xs text-muted-foreground">{t("store.receipt.taxes.previewHint")}</p> : null}
      </FormSection>

      {/* ONE surface, two sections: the outstanding lines on the left, the line
          being completed on the right, collapsing to one-at-a-time below `md`.
          This used to be `ReceiptItemPicker` opening `ReceiptLineDialog` on top
          of itself. The tray's Edit button still opens the dialog -- that row is
          already on the receipt and has no picker behind it. */}
      {hasPurchaseOrders && !isEdit ? (
        <ReceiptItemWorkbench
          show={pickerOpen}
          onClose={() => setPickerOpen(false)}
          lines={available}
          projectNames={titles.links === links ? titles.names?.slice(rows.length) : []}
          purchaseOrders={selectedPurchaseOrders}
          selectedPurchaseOrder={activePurchaseOrder}
          onPurchaseOrderChange={setActivePurchaseOrder}
          pickedKeys={pickedKeys}
          onPick={pickLine}
          row={editingRow}
          info={editingRow ? uomInfo[editingRow._rid] : null}
          uomError={editingRow ? uomErrors[editingRow._rid] : null}
          pricingUom={editingRow ? pricingUomByRid[editingRow._rid] || "" : ""}
          rateEditable={rateEditable || !editingRow?.purchase_order_item}
          plateEnabled={plateConfig.enabled}
          plateRow={!!editingRow && !!plateItems[editingRow._rid]}
          plateConfig={plateConfig}
          company={doc.company}
          onItemChange={handleItemChange}
          onSave={(next) => patchById(next._rid, next)}
        />
      ) : null}

      {/* Tray edit. NOT gated on `fromPo`: the workbench covers ADDING a line,
          while this row is already on the receipt, so there is no picker behind
          it to stack on. Gating this on the purpose is what broke the Edit
          button on a PO receipt -- it set `editing`, and the only surface that
          reads `editing` for that purpose was the workbench, which is closed.

          Gated on `!pickerOpen` so the two can never be open at once: picking a
          line inside the workbench sets `editing` too, and that must show in the
          workbench's own pane rather than in a dialog on top of it. */}
      <ReceiptLineDialog
        show={!!editingRow && !pickerOpen}
        onClose={() => setEditing(null)}
        row={editingRow}
        info={editingRow ? uomInfo[editingRow._rid] : null}
        uomError={editingRow ? uomErrors[editingRow._rid] : null}
        pricingUom={editingRow ? pricingUomByRid[editingRow._rid] || "" : ""}
        rateEditable={rateEditable || !editingRow?.purchase_order_item}
        plateEnabled={plateConfig.enabled}
        plateRow={!!editingRow && !!plateItems[editingRow._rid]}
        plateConfig={plateConfig}
        company={doc.company}
        onItemChange={handleItemChange}
        onSave={(next) => patchById(next._rid, next)}
      />
    </div>
  );
}
