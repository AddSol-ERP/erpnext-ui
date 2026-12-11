import { useTranslation } from "react-i18next";
import { stockCoverage } from "./stockCoverage";
import { StatusBadge } from "../../../components/List/StatusBadge";
import { CircleAlert, CircleCheck, CircleHelp, CircleX, PackageCheck } from "lucide-react";

const TONES = { covered: "complete", partial: "pending", none: "danger", tracked: "info", unknown: "open", incoming: "open" };
const INDICATORS = { covered: [CircleCheck, "text-emerald-600 dark:text-emerald-400"], partial: [CircleAlert, "text-amber-600 dark:text-amber-400"], none: [CircleX, "text-destructive"], tracked: [CircleHelp, "text-sky-600 dark:text-sky-400"], unknown: [CircleHelp, "text-muted-foreground"], incoming: [PackageCheck, "text-muted-foreground"] };

export default function StockAvailability({ item, incoming = false, compact = false }) {
  const { t } = useTranslation();
  const coverage = stockCoverage(item, incoming);
  const [Icon, color] = INDICATORS[coverage];
  const detail = [t(`store.giveItems.stockCoverage.${coverage}`), coverage !== "incoming" && item.warehouse_stock_qty != null ? `${t("store.giveItems.stockOnHand")}: ${item.warehouse_stock_qty} ${item.stock_uom || ""}` : ""].filter(Boolean).join(" · ");
  if (compact) return <span className={`inline-flex shrink-0 items-center gap-1 text-xs ${color}`} role="img" tabIndex={0} aria-label={detail} title={detail}>
    <Icon className="size-4" aria-hidden="true" />
    {coverage !== "incoming" && item.warehouse_stock_qty != null && <span aria-hidden="true" className="tabular-nums">{item.warehouse_stock_qty}</span>}
  </span>;
  return <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
    <StatusBadge tone={TONES[coverage]} className="[&>span:last-child]:whitespace-normal">{t(`store.giveItems.stockCoverage.${coverage}`)}</StatusBadge>
    {coverage !== "incoming" && item.warehouse_stock_qty != null && <span className="break-words text-xs text-muted-foreground">{t("store.giveItems.stockOnHand")}: {item.warehouse_stock_qty} {item.stock_uom}</span>}
  </div>;
}
