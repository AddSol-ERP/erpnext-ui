import { useTranslation } from "react-i18next";

const TONES = {
  green: "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  orange: "border-orange-500/30 bg-orange-500/10 text-orange-800 dark:text-orange-300",
  red: "border-red-500/30 bg-red-500/10 text-red-800 dark:text-red-300",
  no_data: "border-border bg-muted/50 text-muted-foreground",
};
const DOTS = {
  green: "bg-emerald-500",
  orange: "bg-orange-500",
  red: "bg-red-500",
  no_data: "bg-muted-foreground/50",
};

export default function ProjectHealthIndicators({ health, completion }) {
  const { t } = useTranslation();
  const cost = health?.cost || {};
  const quality = health?.quality || {};
  const schedule = health?.schedule || {};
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
    <div className="flex min-w-0 flex-nowrap items-center gap-1" role="group" aria-label={`${t("projects.completion")}, ${t("projects.health.title")}`}>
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
          className={`inline-flex min-w-0 shrink items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-1 text-[10px] leading-none ${TONES[item.status] || TONES.no_data}`}
        >
          <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${DOTS[item.status] || DOTS.no_data}`} />
          <span className="truncate font-semibold">{item.label}</span>
        </span>
      ))}
    </div>
  );
}
