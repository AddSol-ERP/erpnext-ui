import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import FieldRenderer from "./FieldRenderer";

// Add a row only after upload succeeds, so cancelling file selection cannot
// leave a required but empty attachment row on the BOM.
export default function InlineVendorFiles({ title, value, onChange, disabled, attachmentDoctype, attachmentDocname }) {
  const { t } = useTranslation();
  const rows = useRef(value || []);
  const mounted = useRef(true);
  useEffect(() => { rows.current = value || []; }, [value]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const update = (next) => { rows.current = next; onChange(next); };
  return <section className="min-w-0 border-t border-border/60 pt-3">
    <h3 className="mb-2 text-sm font-semibold">{title}</h3>
    {value?.length ? <ul className="divide-y divide-border/60">{value.map((row, index) => <li key={row.name || index} className="flex min-w-0 items-center gap-3 py-2">
      <div className="min-w-0 flex-1">{/^\/(?:private\/)?files\//.test(row.vendor_file || "") ? <a className="block break-words text-sm text-primary underline" href={row.vendor_file} target="_blank" rel="noopener noreferrer">{row.file_name || row.vendor_file.split("/").pop()}</a> : <span className="break-words text-sm text-muted-foreground">{row.vendor_file || t("common.noData")}</span>}</div>
      {!disabled && <Button type="button" variant="ghost" size="icon-sm" className="text-destructive" aria-label={`${t("common.delete")} · ${t("common.row", { n: index + 1 })}`} onClick={() => update(rows.current.filter((_, rowIndex) => rowIndex !== index))}><Trash2 /></Button>}
    </li>)}</ul> : <p className="py-2 text-sm text-muted-foreground">{t("common.noData")}</p>}
    {!disabled && <div className="mt-2"><FieldRenderer type="attach" value="" attachmentCamera attachmentField="vendor_file" attachmentLabel={t("attachments.addFiles")} attachmentDoctype={attachmentDoctype} attachmentDocname={attachmentDocname} onChange={(url) => { if (mounted.current && url) update([...rows.current, { vendor_file: url }]); }} /></div>}
  </section>;
}
