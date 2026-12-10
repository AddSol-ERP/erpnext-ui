import { CalendarDays, FolderKanban } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StatusBadge } from "../../components/List/StatusBadge";
import { statusTone } from "../../components/List/statusTones";
import ProjectHealthIndicators from "../../components/List/ProjectHealthIndicators";

export default function ProjectKanbanCard({ project, health, onOpen }) {
  const { t } = useTranslation();
  const completion = Math.max(0, Math.min(100, Number(project.percent_complete) || 0));
  const detail = [project.customer || t("projects.noCustomer"), project.name].filter(Boolean).join(" · ");

  return (
    <button
      type="button"
      onClick={() => onOpen(project)}
      className="group flex h-44 min-w-0 flex-col rounded-lg border border-border/70 bg-card p-3.5 text-start shadow-sm transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-4"
    >
      <span className="flex min-w-0 items-center gap-3">
        {project.customer_image ? (
          <img src={project.customer_image} alt="" className="size-10 shrink-0 rounded-lg border border-border/60 bg-background object-contain p-0.5" />
        ) : (
          <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><FolderKanban className="size-5" /></span>
        )}
        <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
          <span className="min-w-0 truncate text-sm font-semibold tracking-tight text-foreground" title={project.project_name || project.name}>
            {project.project_name || project.name}
          </span>
          {project.status ? <StatusBadge tone={statusTone(project.status)} className="shrink-0">{project.status}</StatusBadge> : null}
        </span>
      </span>

      <span className="mt-3 block truncate text-xs text-muted-foreground" title={detail}>
        {detail}
      </span>

      <span className="mt-2 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <CalendarDays aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="truncate" title={project.expected_end_date || t("projects.noDueDate")}>
          {project.expected_end_date || t("projects.noDueDate")}
        </span>
      </span>

      <span className="mt-auto block border-t border-border/60 pt-2.5">
        <ProjectHealthIndicators health={health} completion={completion.toFixed(0)} />
      </span>
    </button>
  );
}
