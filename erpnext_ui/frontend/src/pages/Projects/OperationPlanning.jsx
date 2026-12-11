import { useEffect } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CalendarDays, ClipboardList, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import DashboardShell from "../../components/dashboard/DashboardShell";
import GenericFormPage from "../../components/GenericForm";
import GenericListPage from "../../components/GenericList";
import { useHeader } from "../../context/HeaderContext";
import { useRole } from "../../context/RoleContext";
import { operationPlanningPath, operationPlanningBreadcrumbs } from "./operationPlanningContext";

const SCHEDULE = "Operation Schedule Plan";

function PlanningCard({ icon, title, list, create }) {
  const { t } = useTranslation();
  const Icon = icon;
  return <section className="relative min-w-0 rounded-md border border-border bg-card transition-colors hover:border-primary/50">
    <Link to={list} className="flex min-h-44 flex-col items-center justify-center gap-3 rounded-md px-3 pb-14 pt-7 text-center font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
      <span className="rounded-md bg-primary/10 p-3"><Icon aria-hidden="true" className="size-7" /></span>
      <span className="break-words">{title}</span>
    </Link>
    {create && <Button asChild size="icon" className="absolute bottom-3 end-3 size-11 rounded-full">
      <Link to={create} aria-label={t("common.createNew", { name: title })}><Plus aria-hidden="true" /></Link>
    </Button>}
  </section>;
}

export default function OperationPlanning() {
  const { project } = useParams();
  const { t } = useTranslation();
  const { setHeader } = useHeader();
  const { doctypeAccess } = useRole();
  const access = doctypeAccess.planning?.[SCHEDULE];
  const query = `?project=${encodeURIComponent(project)}`;
  const schedule = `${operationPlanningPath(project)}/${encodeURIComponent(SCHEDULE)}`;

  useEffect(() => {
    setHeader({ title: t("projects.planningHubTitle"), subtitle: project, breadcrumbs: operationPlanningBreadcrumbs(t, project) });
    return () => setHeader({});
  }, [project, setHeader, t]);

  return <DashboardShell>
    <div className="grid grid-cols-2 gap-3 sm:gap-4">
      <PlanningCard icon={ClipboardList} title={t("sales.costAndSchedule.tiles.predesignCost.title")}
        list={`/sales/PreDesign Cost${query}`} create={`/sales/PreDesign Cost/new${query}`} />
      {access?.read && <PlanningCard icon={CalendarDays} title={t("sales.costAndSchedule.tiles.operationSchedulePlan.title")}
        list={schedule} create={access.create ? `${schedule}/new` : undefined} />}
    </div>
  </DashboardShell>;
}

export function OperationPlanningDocument({ form = false }) {
  const { project, doctype, name } = useParams();
  const { doctypeAccess, loading } = useRole();
  if (loading) return null;
  const access = doctypeAccess.planning?.[SCHEDULE];
  if (doctype !== SCHEDULE || !access?.read || (form && name === "new" && !access.create)) {
    return <Navigate to={`/projects/view/${encodeURIComponent(project)}/planning`} replace />;
  }
  const Page = form ? GenericFormPage : GenericListPage;
  return <Page key={JSON.stringify([project, doctype, name])} planningAccess={access} />;
}
