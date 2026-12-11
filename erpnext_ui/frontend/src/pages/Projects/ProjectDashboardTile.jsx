import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

export default function ProjectDashboardTile({ to, title, icon, total, children }) {
  const { t } = useTranslation();
  const Icon = icon;
  return (
    <section className="group relative space-y-3 rounded-none bg-card p-4 ring-1 ring-border transition-shadow hover:ring-primary/40 focus-within:ring-primary/40">
      <Link to={to} aria-label={title} className="absolute inset-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
      <div className="pointer-events-none flex items-center gap-2 font-semibold text-primary">
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        <span>{title}</span>
      </div>
      <p className="pointer-events-none text-sm text-muted-foreground">{t("projects.visibleCount", { total })}</p>
      {children}
    </section>
  );
}
