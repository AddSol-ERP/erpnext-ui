import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";

// The review keeps the same setup and item sections as the Stock Entry page.
export default function StockEntryReviewLayout({ doc, setup, items, additional, onFullForm }) {
  const { t } = useTranslation();
  const [setupOpen, setSetupOpen] = useState(true);
  return <div className="space-y-2 pt-4">
    <section className="rounded-none bg-card p-4 ring-1 ring-foreground/10">
      <div className={`flex items-center justify-between gap-2 ${setupOpen ? "border-b border-border pb-2" : ""}`}>
        {setupOpen ? <h2 className="text-xs font-semibold text-muted-foreground">{t("store.entry.basicConfig")}</h2> : <p className="min-w-0 break-words text-sm"><strong>{doc.stock_entry_type || doc.purpose || "—"}</strong>{doc.company && <span className="ms-2 text-muted-foreground">{doc.company}</span>}</p>}
        <div className="flex shrink-0 items-center gap-1"><Button type="button" variant="outline" size="sm" onClick={onFullForm}>{t("store.giveItems.fullEntry")}</Button><Button type="button" variant="ghost" size="icon-sm" aria-expanded={setupOpen} aria-label={t(setupOpen ? "store.entry.collapse" : "store.entry.expand")} onClick={() => setSetupOpen((value) => !value)}>{setupOpen ? <ChevronUp /> : <ChevronDown />}</Button></div>
      </div>
      {setupOpen && <div className="pt-3">{setup}</div>}
    </section>
    <section className="min-w-0 rounded-none bg-card p-4 ring-1 ring-foreground/10">{items}</section>
    {additional}
  </div>;
}
