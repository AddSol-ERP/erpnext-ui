import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { get } from "../../../services/api";
import AppModal from "../../../components/AppModal";
import { StatusBadge } from "../../../components/List/StatusBadge";
import { statusTone } from "../../../components/List/statusTones";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import Timeline from "../projects/Timeline";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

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
    {result.order !== order?.name ? <p className="text-sm text-muted-foreground">{t("common.loading")}</p> : result.error ? <p role="alert" className="text-sm text-destructive">{result.error}</p> : !result.cards.length ? <p className="text-sm text-muted-foreground">{t("manufacturing.noVisibleJobCards")}</p> : <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><p className="text-sm text-muted-foreground">{t("production.jobProgressHelp")}</p><span className="text-sm font-medium">{t("production.jobCardsCompleted", { completed: result.cards.filter((card) => card.status === "Completed").length, total: result.cards.length })}</span></div>
      <Tabs defaultValue="progress" className="space-y-2">
        <TabsList><TabsTrigger value="progress">{t("production.jobProgressTab", { defaultValue: "Progress" })}</TabsTrigger><TabsTrigger value="timeline">{t("manufacturing.timeline")}</TabsTrigger></TabsList>
        <TabsContent value="progress" className="divide-y divide-border border-y border-border">
          {result.cards.map((card) => {
            const qty = Number(card.for_quantity) || 0;
            const completed = Number(card.total_completed_qty) || 0;
            const percent = qty > 0 ? Math.max(0, Math.min(100, 100 * completed / qty)) : 0;
            return <article key={card.name} className="grid gap-2 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,14rem)] sm:items-center sm:gap-4">
              <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="break-words font-medium [overflow-wrap:anywhere]">{card.operation || "—"}</p><div className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground"><Button variant="link" className="h-auto p-0 text-xs" onClick={() => onJob(card)}>{card.name}</Button>{card.workstation && <span className="break-words">· {card.workstation}</span>}</div></div><StatusBadge tone={statusTone(card.status)}>{card.status || "—"}</StatusBadge></div>
              <div><div className="mb-1 flex justify-between gap-3 text-xs"><span className="text-muted-foreground">{t("production.jobProgress")}: {completed} / {qty}</span><span className="font-medium tabular-nums">{Math.round(percent)}%</span></div><Progress value={percent} className="h-1.5" /></div>
            </article>;
          })}
        </TabsContent>
        <TabsContent value="timeline" className="space-y-2"><p className="text-xs text-muted-foreground">{t("production.jobTimelineHelp", { defaultValue: "Compare planned dates with recorded work. Select a job card to open it." })}</p><Timeline orders={[order]} cards={result.cards} onJob={onJob} compact /></TabsContent>
      </Tabs>
    </div>}
  </AppModal>;
}
