import { useTranslation } from "react-i18next";
import { Progress } from "@/components/ui/progress";
import { statusBadgeOutlineClass, statusDotClass } from "./statusTones";

// Server-side health vocabulary -> the shared tone keys. The hues live in
// statusTones.js, so project health cannot drift from every other badge.
const HEALTH_TONE = { green: "complete", orange: "pending", red: "danger", no_data: "open" };
const toneOf = (status) => HEALTH_TONE[status] || "open";

export default function ProjectHealthIndicators({ health, completion }) {
  const { t } = useTranslation();
  const cost = health?.cost || {};
  const quality = health?.quality || {};
  const schedule = health?.schedule || {};
  const operationProgress = health?.operation_progress || {};
  const items = [
    {
      key: "cost",
      label: t("projects.health.cost"),
      status: cost.status || "no_data",
      detail: cost.over_budget_percent == null
        ? t("projects.health.noData")
        : t("projects.health.overBudget", { percent: cost.over_budget_percent }),
    },
    {
      key: "quality",
      label: t("projects.health.quality"),
      status: quality.status || "no_data",
      detail: quality.status
        ? t("projects.health.qualityCounts", {
            accepted: quality.accepted || 0,
            rejected: quality.rejected || 0,
            pending: quality.pending || 0,
          })
        : t("projects.health.noData"),
    },
    {
      key: "schedule",
      label: t("projects.health.schedule"),
      status: schedule.status || "no_data",
      detail: schedule.days_late == null
        ? t("projects.health.noData")
        : t("projects.health.daysLate", { days: schedule.days_late }),
    },
  ];

  return (
    <div className="min-w-0 space-y-1.5" role="group" aria-label={`${t("projects.completion")}, ${t("projects.health.title")}`}>
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-1.5 py-1 text-[10px] leading-none text-primary" title={`${t("projects.completion")}: ${completion}%`}>
          <span className="font-medium">{t("projects.completion")}</span>
          <span className="font-semibold tabular-nums">{completion}%</span>
        </span>
        {items.map((item) => (
          <span
            key={item.key}
            title={`${item.label}: ${t(`projects.health.status.${item.status}`)}. ${item.detail}`}
            aria-label={`${item.label}: ${t(`projects.health.status.${item.status}`)}. ${item.detail}`}
            role="img"
            className={`inline-flex min-w-0 shrink items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-1 text-[10px] leading-none ${statusBadgeOutlineClass(toneOf(item.status))}`}
          >
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${statusDotClass(toneOf(item.status))}`} />
            <span className="truncate font-semibold">{item.label}</span>
          </span>
        ))}
      </div>
      {operationProgress.status === "available" && <div className="w-full space-y-1.5 py-1">
        {["operational", "financial"].map((dimension) => {
          const percent = Math.max(0, Math.min(100, Number(operationProgress[`${dimension}_percent`]) || 0));
          const label = t(`projects.health.${dimension}Progress`);
          return <div key={dimension} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1">
            <span className="truncate text-[10px] leading-none text-muted-foreground">{label}</span>
            <span className="text-[10px] font-semibold leading-none tabular-nums text-foreground">{Math.round(percent)}%</span>
            <Progress
              value={percent}
              aria-label={label}
              className="col-span-2 h-1.5"
              indicatorClassName={dimension === "operational" ? "bg-success" : "bg-info"}
            />
          </div>;
        })}
      </div>}
    </div>
  );
}
