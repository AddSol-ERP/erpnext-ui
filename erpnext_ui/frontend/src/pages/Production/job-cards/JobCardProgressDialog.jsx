import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { get } from "../../../services/api";
import AppModal from "../../../components/AppModal";
import { StatusBadge } from "../../../components/List/StatusBadge";
import { statusTone } from "../../../components/List/statusTones";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import Timeline from "../projects/Timeline";

export default function JobCardProgressDialog({ order, onClose, onJob }) {
  const { t } = useTranslation();
  const [result, setResult] = useState({ order: "", cards: [], error: "" });
  useEffect(() => {
    if (!order?.name) return;
    let active = true;
    (async () => {
      try {
        const names = [];
        let page;
        do {
          const response = await get("resource/Job Card", {
            fields: JSON.stringify(["name"]),
            filters: JSON.stringify([["work_order", "=", order.name], ["docstatus", "!=", 2]]),
            order_by: "sequence_id asc, creation asc", limit_start: names.length, limit_page_length: 100,
          });
          page = response.data || [];
          names.push(...page.map((row) => row.name));
        } while (page.length === 100);
        const cards = await Promise.all(names.map(async (name) => (await get(`resource/Job Card/${encodeURIComponent(name)}`)).data));
        if (active) setResult({ order: order.name, cards, error: "" });
      } catch (error) {
        if (active) setResult({ order: order.name, cards: [], error: error.message || t("production.loadFailed") });
      }
    })();
    return () => { active = false; };
  }, [order?.name, t]);

  return <AppModal show={!!order} onClose={onClose} width="full" title={t("production.jobProgressTitle", { name: order?.name || "" })}>
    {result.order !== order?.name ? <p className="text-sm text-muted-foreground">{t("common.loading")}</p> : result.error ? <p role="alert" className="text-sm text-destructive">{result.error}</p> : !result.cards.length ? <p className="text-sm text-muted-foreground">{t("manufacturing.noVisibleJobCards")}</p> : <div className="space-y-5">
      <p className="text-sm text-muted-foreground">{t("production.jobProgressHelp")}</p>
      <div className="overflow-x-auto"><table className="w-full text-start text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="p-2 text-start">{t("production.jobCards")}</th><th className="p-2 text-start">{t("production.operations")}</th><th className="p-2 text-start">{t("common.status")}</th><th className="min-w-40 p-2 text-start">{t("production.jobProgress")}</th></tr></thead><tbody>{result.cards.map((card) => {
        const qty = Number(card.for_quantity) || 0;
        const completed = Number(card.total_completed_qty) || 0;
        const percent = qty > 0 ? Math.max(0, Math.min(100, 100 * completed / qty)) : 0;
        return <tr key={card.name} className="border-b border-border/50"><td className="p-2"><Button variant="link" className="h-auto p-0" onClick={() => onJob(card)}>{card.name}</Button></td><td className="p-2">{card.operation || "—"}<span className="block text-xs text-muted-foreground">{card.workstation || "—"}</span></td><td className="p-2"><StatusBadge tone={statusTone(card.status)}>{card.status || "—"}</StatusBadge></td><td className="p-2"><div className="mb-1 flex justify-between gap-2 text-xs"><span>{completed} / {qty}</span><span>{Math.round(percent)}%</span></div><Progress value={percent} className="h-1.5" /></td></tr>;
      })}</tbody></table></div>
      <section className="space-y-3"><h3 className="text-sm font-semibold">{t("manufacturing.timeline")}</h3><Timeline orders={[order]} cards={result.cards} onJob={onJob} /></section>
    </div>}
  </AppModal>;
}
