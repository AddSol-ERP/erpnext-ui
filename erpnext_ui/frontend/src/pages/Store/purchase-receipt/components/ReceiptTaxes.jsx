import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { hasInvalidReceiptTaxReference, moveReceiptTax, removeReceiptTax } from "../../../../lib/receiptTaxRows";
import AppModal from "../../../../components/AppModal";
import { FormField } from "../../../../components/FormField";
import LinkField from "../../../../components/LinkField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const chargeTypes = ["Actual", "On Net Total", "On Previous Row Amount", "On Previous Row Total", "On Item Quantity"];

export default function ReceiptTaxes({ doc, error, automaticTaxRows, onChange, onDiscountChange }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(null);
  const [rowError, setRowError] = useState("");
  const rows = draft?.taxes || [];
  const readOnly = Boolean(doc.docstatus);
  const working = draft || doc;
  const updateTaxes = (taxes) => setDraft((previous) => ({ ...previous, taxes }));
  const updateDiscount = (patch) => setDraft((previous) => ({ ...previous, ...patch }));
  const change = (index, patch) => updateTaxes(rows.map((row, i) => i === index ? { ...row, ...patch } : row));
  const open = () => { setRowError(""); setDraft({ taxes: (doc.taxes || []).map((row) => ({ ...row })), apply_discount_on: doc.apply_discount_on, additional_discount_percentage: doc.additional_discount_percentage, discount_amount: doc.discount_amount }); };
  const apply = () => {
    if (hasInvalidReceiptTaxReference(rows)) {
      setRowError(t("store.receipt.taxes.invalidReference"));
      return;
    }
    if (JSON.stringify(rows) !== JSON.stringify(doc.taxes || [])) onChange(rows);
    onDiscountChange({ apply_discount_on: working.apply_discount_on, additional_discount_percentage: working.additional_discount_percentage, discount_amount: working.discount_amount });
    setDraft(null);
  };
  const updateOrder = (next) => {
    if (!next) { setRowError(t("store.receipt.taxes.dependencyError")); return; }
    setRowError("");
    updateTaxes(next);
  };
  const options = (values, prefix) => values.map((value) => <option key={value} value={value}>{t(`store.receipt.taxes.${prefix}.${value}`)}</option>);


  return (
    <>
    {!readOnly ? <Button type="button" size="sm" variant="outline" onClick={open}><Plus />{t("store.receipt.taxes.editCharges")}</Button> : null}
    <AppModal show={Boolean(draft)} onClose={() => setDraft(null)} title={t("store.receipt.taxes.title")} width="xl" footer={<><Button type="button" variant="outline" onClick={() => setDraft(null)}>{t("common.cancel")}</Button><Button type="button" onClick={apply}>{t("store.receipt.taxes.apply")}</Button></>}>

      <p className="text-sm text-muted-foreground">{t("store.receipt.taxes.hint")}</p>
      <p className="mt-1 text-xs text-muted-foreground">{t("store.receipt.taxes.orderHint")}</p>
      {rowError ? <p role="alert" className="mt-2 text-sm text-destructive">{rowError}</p> : null}
      {automaticTaxRows ? <p className="mt-2 text-xs text-muted-foreground">{t("store.receipt.taxes.automaticRows")}</p> : null}
      <div className="mt-2 divide-y divide-border/60">
      {rows.map((row, index) => (
        <div key={row.name || index} className="grid gap-x-3 gap-y-2 py-3 sm:grid-cols-2 lg:grid-cols-6 [&_[data-slot=input]]:h-8">
          <div className="flex items-center justify-between sm:col-span-2 lg:col-span-6">
            <span className="text-xs font-semibold text-muted-foreground">{t("store.receipt.taxes.rowNumber", { number: index + 1 })}</span>
            <div className="flex items-center gap-1">
              <Button type="button" variant="ghost" size="sm" disabled={index === 0} aria-label={t("store.receipt.taxes.moveUp")} onClick={() => updateOrder(moveReceiptTax(rows, index, index - 1))}><ArrowUp className="size-4" /></Button>
              <Button type="button" variant="ghost" size="sm" disabled={index === rows.length - 1} aria-label={t("store.receipt.taxes.moveDown")} onClick={() => updateOrder(moveReceiptTax(rows, index, index + 1))}><ArrowDown className="size-4" /></Button>
              <Button type="button" variant="ghost" size="sm" aria-label={t("store.receipt.taxes.remove")} onClick={() => updateOrder(removeReceiptTax(rows, index))}><Trash2 className="size-4" /></Button>
            </div>
          </div>
          <FormField label={t("store.receipt.taxes.account")} required className="lg:col-span-2">
            <LinkField doctype="Account" value={row.account_head || ""} disabled={readOnly}
              filters={{ company: doc.company, is_group: 0 }}
              onChange={(value) => change(index, { account_head: value || "", description: row.description || value || "" })} />
          </FormField>
          <FormField label={t("store.receipt.taxes.costCenter")}>
            <LinkField doctype="Cost Center" value={row.cost_center || ""} disabled={readOnly}
              filters={{ company: doc.company, is_group: 0 }} onChange={(value) => change(index, { cost_center: value || "" })} />
          </FormField>
          <FormField label={t("store.receipt.taxes.description")} required className="lg:col-span-2">
            <Input value={row.description || ""} disabled={readOnly} onChange={(e) => change(index, { description: e.target.value })} />
          </FormField>
          <FormField label={t("store.receipt.taxes.type")} required>
            <select className="h-8 w-full rounded-md border bg-background px-2 text-sm" value={row.charge_type || "On Net Total"} disabled={readOnly}
              onChange={(e) => change(index, { charge_type: e.target.value, row_id: "", tax_amount: 0, rate: 0 })}>
              {options(chargeTypes, "types")}
            </select>
          </FormField>
          <FormField label={t(row.charge_type === "Actual" ? "store.receipt.taxes.amount" : "store.receipt.taxes.rate")}>
            <Input type="number" min="0" step="any" disabled={readOnly} value={(row.charge_type === "Actual" ? row.tax_amount : row.rate) ?? ""}
              onChange={(e) => change(index, { [row.charge_type === "Actual" ? "tax_amount" : "rate"]: e.target.value })} />
          </FormField>
          {row.charge_type?.startsWith("On Previous Row") ? (
            <FormField label={t("store.receipt.taxes.referenceRow")} required>
              <select className="h-8 w-full rounded-md border bg-background px-2 text-sm" value={row.row_id || ""} disabled={readOnly} onChange={(e) => { setRowError(""); change(index, { row_id: e.target.value }); }}>
                <option value="">{t("store.receipt.taxes.selectPreviousRow")}</option>
                {rows.slice(0, index).map((source, sourceIndex) => <option key={source.name || sourceIndex} value={String(sourceIndex + 1)}>{sourceIndex + 1}. {source.description || source.account_head || t("store.receipt.taxes.rowNumber", { number: sourceIndex + 1 })}</option>)}
              </select>
            </FormField>
          ) : null}
          <FormField label={t("store.receipt.taxes.appliesTo")}>
            <select className="h-8 w-full rounded-md border bg-background px-2 text-sm" value={row.category || "Total"} disabled={readOnly} onChange={(e) => change(index, { category: e.target.value })}>
              {options(["Total", "Valuation", "Valuation and Total"], "categories")}
            </select>
          </FormField>
          <FormField label={t("store.receipt.taxes.direction")}>
            <select className="h-8 w-full rounded-md border bg-background px-2 text-sm" value={row.add_deduct_tax || "Add"} disabled={readOnly} onChange={(e) => change(index, { add_deduct_tax: e.target.value })}>
              {options(["Add", "Deduct"], "directions")}
            </select>
          </FormField>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(Number(row.included_in_print_rate))} disabled={readOnly} onChange={(e) => change(index, { included_in_print_rate: e.target.checked ? 1 : 0 })} />{t("store.receipt.taxes.included")}</label>

          </div>

        </div>
      ))}
      </div>
      {!readOnly ? <Button className="mt-2" type="button" variant="outline" size="sm" onClick={() => updateTaxes([...rows, { charge_type: "Actual", category: "Total", add_deduct_tax: "Add", account_head: "", description: "", tax_amount: 0, rate: 0 }])}><Plus />{t("store.receipt.taxes.add")}</Button> : null}
      <div className="mt-3 grid gap-3 border-t border-border/60 pt-3 sm:grid-cols-3 [&_[data-slot=input]]:h-8">
        <FormField label={t("store.receipt.taxes.discountBasis")}>
          <select className="h-8 w-full rounded-md border bg-background px-2 text-sm" value={working.apply_discount_on || "Net Total"} disabled={readOnly} onChange={(e) => updateDiscount({ apply_discount_on: e.target.value })}>
            <option value="Net Total">{t("store.receipt.taxes.netTotal")}</option>
            <option value="Grand Total">{t("store.receipt.taxes.grandTotal")}</option>
          </select>
        </FormField>
        <FormField label={t("store.receipt.taxes.discountPercentage")}>
          <Input type="number" min="0" max="100" step="any" value={working.additional_discount_percentage || ""} disabled={readOnly} onChange={(e) => updateDiscount({ apply_discount_on: working.apply_discount_on || "Net Total", additional_discount_percentage: e.target.value, discount_amount: 0 })} />
        </FormField>
        <FormField label={t("store.receipt.taxes.discountAmount")}>
          <Input type="number" min="0" step="any" value={Number(working.additional_discount_percentage) ? "" : (working.discount_amount || "")} disabled={readOnly || Boolean(Number(working.additional_discount_percentage))} onChange={(e) => updateDiscount({ apply_discount_on: working.apply_discount_on || "Net Total", additional_discount_percentage: 0, discount_amount: e.target.value })} />
        </FormField>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{t("store.receipt.taxes.discountHint")}</p>
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{t("store.receipt.taxes.unavailable")}: {error}</p> : null}
    </AppModal>
    </>
  );
}
