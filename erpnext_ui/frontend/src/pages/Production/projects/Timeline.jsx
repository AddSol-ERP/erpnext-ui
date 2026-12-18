import { useTranslation } from "react-i18next";

import { useEffect, useState } from "react";
import { timelineRows, stamp } from "./manufacturingTimeline";
export default function Timeline({ orders, cards, onOrder, onJob, compact = false }) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer); }, []);
  const rows = timelineRows(orders, cards, now);
  const dates = rows.flatMap((r) => [r.start, r.end, r.actualStart, r.actualEnd]).map(stamp).filter(Number.isFinite);
  if (!rows.length) return <p className="text-sm text-muted-foreground">{t("manufacturing.noOrders")}</p>;
  const min = dates.length ? Math.min(...dates) : now;
  const max = Math.max(min + 86400000, ...dates);
  const bar = (start, end, actual, key) => {
    const a = stamp(start), b = stamp(end);
    if (!Number.isFinite(a)) return null;
    return <span key={key} title={`${start} → ${end || "…"}`} className={`absolute h-2 rounded ${actual ? "top-4 bg-success" : "top-1 bg-primary/40"}`}
      style={{ left: `${Math.max(0, 100 * (a - min) / (max - min))}%`, width: `${Math.max(0.5, 100 * ((Number.isFinite(b) ? b : a) - a) / (max - min))}%` }} />;
  };
  const columns = compact ? "grid-cols-[180px_1fr_160px] gap-2" : "grid-cols-[260px_1fr_180px] gap-4";
  return <div className="overflow-x-auto"><div className={compact ? "min-w-[640px]" : "min-w-[800px] space-y-2"}>
    <div className={`grid ${columns} text-xs text-muted-foreground`}><span>{t("manufacturing.timelineLegend")}</span><span className="flex justify-between"><span>{new Date(min).toLocaleString()}</span><span>{new Date(max).toLocaleString()}</span></span><span>{t("manufacturing.execution")}</span></div>
    {rows.map((row) => <div key={row.name} className={`grid ${columns} items-center border-b ${compact ? "py-1" : "py-2"} text-xs`}>
      {(row.kind === "job" ? onJob : onOrder) ? <button type="button" className={`text-start hover:underline ${row.kind === "job" ? "ps-5" : "font-semibold"}`} onClick={() => row.kind === "job" ? onJob(row) : onOrder(row)}>{row.name}<span className="block text-muted-foreground">{row.operation || row.production_item} · {row.status}</span></button> : <span className="font-semibold">{row.name}<span className="block font-normal text-muted-foreground">{row.operation || row.production_item} · {row.status}</span></span>}
      <div className="relative h-7 rounded bg-muted">{bar(row.start, row.end, false)}{row.kind === "job" ? (row.time_logs || []).filter((log) => log.from_time).map((log, index) => bar(log.from_time, log.to_time || new Date(now).toISOString(), true, log.name || index)) : bar(row.actualStart, row.actualEnd, true)}{!row.start && !row.actualStart && <span>{t("manufacturing.unscheduled")}</span>}</div>
      <span>{row.progress.toFixed(0)}% · {Number(row.minutes || 0).toFixed(1)} {t("manufacturing.minutes")}<span className="block text-muted-foreground">{row.actualStart || "—"} → {row.actualEnd || "—"}</span></span>
    </div>)}
  </div></div>;
}
