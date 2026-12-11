import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CalendarDays, CalendarRange, ClipboardList, Factory, Layers, Package, ShoppingCart, Truck } from "lucide-react";
import { get } from "../../services/api";
import { useHeader } from "../../context/HeaderContext";
import DashboardShell from "../../components/dashboard/DashboardShell";
import { Progress } from "@/components/ui/progress";
import { projectDocumentKinds } from "./projectDocuments";
import ProjectOperationApprovalTile from "./ProjectOperationApprovalTile";
import ProjectDashboardTile from "./ProjectDashboardTile";
import { operationPlanningPath } from "./operationPlanningContext";

const ICONS = { plans: CalendarRange, orders: Factory, boms: Layers, requests: ClipboardList, purchase_orders: ShoppingCart, receipts: Package, stock: Truck };
const TILE_GRID = "grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";

export default function ProjectOverview() {
  const { project } = useParams();
  return <ProjectDashboard key={project} project={project} />;
}

function ProjectDashboard({ project }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setHeader } = useHeader();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    get("method/erpnext_ui.project_dashboard.dashboard", { project }).then((response) => { if (active) setData(response.message); }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [project]);
  useEffect(() => {
    setHeader({ title: data?.project?.project_name || project, subtitle: data ? `${data.project.company} · ${project}` : t("projects.overview"), breadcrumbs: [{ label: t("common.home"), path: "/" }, { label: t("projects.title"), path: "/projects" }, { label: data?.project?.project_name || project }], actions: data ? [{ label: t("projects.edit"), variant: "btn-outline-secondary", onClick: () => navigate(`/projects/Project/${encodeURIComponent(project)}`) }] : [] });
    return () => setHeader({});
  }, [data, project, setHeader, t, navigate]);
  const root = `/projects/view/${encodeURIComponent(project)}`;
  const projectQuery = `?project=${encodeURIComponent(project)}`;
  const statistics = data?.statistics || {};
  const tiles = Object.entries(statistics).filter(([key]) => Object.hasOwn(projectDocumentKinds, key));
  const planningTiles = [
    { key: "predesignCost", icon: ClipboardList, list: `/sales/PreDesign Cost${projectQuery}` },
    { key: "operationSchedulePlan", icon: CalendarDays, list: `${operationPlanningPath(project)}/Operation%20Schedule%20Plan` },
  ].filter(({ key }) => Object.hasOwn(statistics, key));
  const completion = Math.max(0, Math.min(100, Number(data?.project?.percent_complete) || 0));

  return <DashboardShell>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {!data && !error && <p>{t("common.loading")}</p>}
    {data && <>
      <section className="space-y-4 rounded-md bg-card p-4 ring-1 ring-border">
        <div className="space-y-2"><div className="flex items-center justify-between gap-3"><span className="text-xs text-muted-foreground">{t("projects.completion")}</span><span className="text-sm font-semibold tabular-nums">{Math.round(completion)}%</span></div><Progress value={completion} aria-label={t("projects.completion")} className="h-2" /></div>
        <div className="grid gap-4 sm:grid-cols-3">
        <dl><dt className="text-xs text-muted-foreground">{t("projects.activity")}</dt><dd className="mt-1 text-sm font-medium">{t(data.project.is_active === "Yes" ? "projects.active" : "projects.inactive")}</dd></dl>
        <dl><dt className="text-xs text-muted-foreground">{t("common.status")}</dt><dd className="mt-1 text-sm font-medium">{data.project.status || "—"}</dd></dl>
        <dl><dt className="text-xs text-muted-foreground">{t("projects.due")}</dt><dd className="mt-1 text-sm font-medium">{data.project.expected_end_date || "—"}</dd></dl>
        </div>
      </section>
      <p className="text-xs text-muted-foreground">{t("projects.visibleStatistics")}</p>
      <div className={TILE_GRID}>
        {tiles.map(([key, stats]) => (
          <ProjectDashboardTile key={key} to={`${root}/documents/${key}`} title={t(projectDocumentKinds[key].label)}
            icon={ICONS[key]} total={stats.total}>
            <div className="pointer-events-none relative z-10 flex flex-wrap gap-1">
              {Object.entries(stats.statuses || {}).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([status, count]) => (
                <button key={status} type="button" className="pointer-events-auto rounded-full bg-muted px-2 py-1 text-xs hover:bg-primary/10 hover:text-primary"
                  onClick={() => navigate(`${root}/documents/${key}?status=${encodeURIComponent(status)}`)}>{status} · {count}</button>
              ))}
            </div>
          </ProjectDashboardTile>
        ))}
        <ProjectOperationApprovalTile project={project} />
      </div>
      {planningTiles.length > 0 && <section aria-labelledby="project-planning-heading" className="space-y-2">
        <h2 id="project-planning-heading" className="font-semibold">{t("projects.planningHubTitle")}</h2>
        <div className={`${TILE_GRID} auto-rows-[minmax(6rem,auto)]`}>
          {planningTiles.map(({ key, icon, list }) => (
            <ProjectDashboardTile key={key} to={list} icon={icon}
              title={t(`sales.costAndSchedule.tiles.${key}.title`)} total={statistics[key].total} />
          ))}
        </div>
      </section>}
    </>}
  </DashboardShell>;
}
