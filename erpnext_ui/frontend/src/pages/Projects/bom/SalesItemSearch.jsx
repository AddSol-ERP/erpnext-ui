import { useState } from "react";
import { ChevronDown, Info, Search } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "../../../components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../../components/ui/tooltip";
import { plainText } from "../../../lib/displayText";

export default function SalesItemSearch({ rows, availableRows = rows, value, selected, disabled, onSelect, t }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selectedRow = rows.find((row) => row.row === selected);
  const description = plainText(selectedRow?.description || "");
  const selectedLabel = selectedRow ? [selectedRow.item_code, description || selectedRow.item_name].filter(Boolean).join(" · ") : value || "";
  const search = query.trim().toLocaleLowerCase();
  const filtered = availableRows.filter((row) => [row.item_code, row.item_name, plainText(row.description), row.sales_order].some((part) => String(part || "").toLocaleLowerCase().includes(search)));

  return <div className="flex min-w-0 items-center gap-1">
    <Popover open={open} onOpenChange={(next) => { setOpen(next); if (!next) setQuery(""); }}>
      <PopoverTrigger asChild>
        <button id="item" type="button" disabled={disabled} className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-input bg-background px-3 text-start text-sm disabled:cursor-not-allowed disabled:opacity-50" aria-label={t("bomCreation.selectProjectItem")}>
          <span className={`min-w-0 flex-1 truncate ${selectedLabel ? "" : "text-muted-foreground"}`}>{selectedLabel || t("bomCreation.selectProjectItem")}</span>
          {value && <span className="shrink-0 text-xs text-primary">{t("bomCreation.changeProduct")}</span>}
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-2rem)] gap-0 p-0">
        <div className="relative border-b border-border p-2">
          <Search aria-hidden="true" className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("bomCreation.searchProducts")} aria-label={t("bomCreation.searchProducts")} className="h-8 w-full rounded-md border border-input bg-background pe-2 ps-8 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </div>
        <div className="max-h-64 overflow-y-auto p-1">
          {filtered.map((row) => <button key={row.row} type="button" className="block w-full min-w-0 rounded px-2 py-2 text-start text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none" onClick={() => { onSelect(row); setOpen(false); setQuery(""); }}>
            <span className="block truncate font-medium">{row.item_code} · {row.item_name}</span>
            {row.description && <span className="block truncate text-xs text-muted-foreground">{plainText(row.description)}</span>}
            <span className="block truncate text-xs text-muted-foreground">{row.sales_order} · {row.qty} {row.uom}</span>
          </button>)}
          {!filtered.length && <p className="px-2 py-3 text-sm text-muted-foreground">{t("bomCreation.noMatchingProducts")}</p>}
        </div>
      </PopoverContent>
    </Popover>
    {selectedRow && <Tooltip><TooltipTrigger asChild><button type="button" aria-label={t("bomCreation.productDetails")} className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"><Info className="size-4" /></button></TooltipTrigger><TooltipContent sideOffset={5} className="max-h-[60vh] max-w-[min(24rem,90vw)] overflow-y-auto whitespace-pre-wrap break-words"><div><strong>{selectedRow.item_name || selectedRow.item_code}</strong>{description && <p className="mt-1">{description}</p>}</div></TooltipContent></Tooltip>}
  </div>;
}
