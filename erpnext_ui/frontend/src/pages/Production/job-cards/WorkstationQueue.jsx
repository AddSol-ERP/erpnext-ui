import { useTranslation } from "react-i18next";
import { ClipboardList, FolderKanban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { StatusBadge } from "../../../components/List/StatusBadge";
import { jobCardActionsFor } from "../actions";
import { formatProject } from "../useProjectNames";

export default function WorkstationQueue({ rows, onOpen }) {
  const { t } = useTranslation();
  return <div className="grid gap-3 p-3 lg:grid-cols-2">{rows.map((item) => {
    const card = item.raw;
    const required = Number(card.for_quantity) || 0;
    const completed = Number(card.total_completed_qty) || 0;
    const percent = required > 0 ? Math.max(0, Math.min(100, (completed / required) * 100)) : 0;
    const actions = jobCardActionsFor(card.status);
    const action = actions.includes("start") ? t("production.reviewAndStart") : actions.includes("resume") ? t("production.reviewAndResume") : t("production.queueReview");
    return <article key={card.name} className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-3 shadow-sm">
      <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="break-words text-sm font-semibold">{card.operation || card.name}</h3><p className="break-all text-xs text-muted-foreground">{card.name}</p>{Number(card.custom_cutting_required) === 1 && <p className="mt-1 text-xs font-medium text-primary">{t("production.cuttingRequired")}</p>}</div><StatusBadge tone={item.status}>{item.statusLabel}</StatusBadge></div>
      <div className="grid gap-1.5 text-xs text-muted-foreground sm:grid-cols-2"><span className="flex min-w-0 items-center gap-1.5"><ClipboardList className="size-3.5 shrink-0" /><span className="truncate">{t("production.workOrder")}: {card.work_order || "—"}</span></span><span className="flex min-w-0 items-center gap-1.5"><FolderKanban className="size-3.5 shrink-0" /><span className="truncate" title={formatProject(card.project, card.project_name)}>{t("production.projectFilter")}: {formatProject(card.project, card.project_name) || "—"}</span></span></div>
      <div><div className="mb-1 flex justify-between gap-2 text-xs"><span className="text-muted-foreground">{t("production.progress")}</span><span className="tabular-nums">{completed} / {required}</span></div><Progress value={percent} className="h-1.5" /></div>
      <div className="flex items-center justify-between gap-2 border-t pt-2"><span className="min-w-0 truncate text-xs text-muted-foreground">{card.production_item || ""}</span><Button type="button" size="sm" variant={actions.includes("start") || actions.includes("resume") ? "default" : "outline"} onClick={() => onOpen(card)}>{action}</Button></div>
    </article>;
  })}</div>;
}
