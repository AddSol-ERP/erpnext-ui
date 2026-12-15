import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

export default function ProjectDashboardTile({ to, title, icon, total, statuses, onStatus, children }) {
  const { t } = useTranslation();
  const breakdown = Object.entries(statuses || {}).sort((a, b) => b[1] - a[1]);
  const badge = "rounded-full bg-muted px-2 py-1 text-xs";
  const Icon = icon;
  return (
    <section className="group relative space-y-3 rounded-none bg-card p-4 ring-1 ring-border transition-shadow hover:ring-primary/40 focus-within:ring-primary/40">
      <Link to={to} aria-label={title} className="absolute inset-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
      <div className="pointer-events-none flex items-center gap-2 font-semibold text-primary">
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        <span>{title}</span>
      </div>
      <p className="pointer-events-none text-sm text-muted-foreground">{t("projects.visibleCount", { total })}</p>
      {breakdown.length > 0 && (
        <div className="pointer-events-none relative z-10 flex flex-wrap gap-1">
          {(onStatus ? breakdown.slice(0, 3) : breakdown).map(([status, count]) => onStatus ? (
            <button key={status} type="button" className={`${badge} pointer-events-auto hover:bg-primary/10 hover:text-primary`}
              onClick={() => onStatus(status)}>{status} · {count}</button>
          ) : (
            <span key={status} className={badge}>{status} · {count}</span>
          ))}
        </div>
      )}
      {children}
    </section>
  );
}
