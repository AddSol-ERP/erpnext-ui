import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BarChart3, Calculator, CalendarDays, Layers, Plus, Users, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import DashboardShell from "../../components/dashboard/DashboardShell";
import GenericFormPage from "../../components/GenericForm";
import GenericListPage from "../../components/GenericList";
import { useHeader } from "../../context/HeaderContext";
import { useRole } from "../../context/RoleContext";
import { operationPlanningPath, operationPlanningBreadcrumbs } from "./operationPlanningContext";

const documents = [
  { key: "operationSchedulePlan", doctype: "Operation Schedule Plan", icon: CalendarDays },
  { key: "operationHead", doctype: "Operation Head", icon: Wrench },
  { key: "resourceType", doctype: "Resource Type", icon: Layers },
  { key: "outsourcedTeam", doctype: "Outsourced Team", icon: Users },
];
const reports = [
  { key: "operationCostSchedule", report: "sales-operation-cost-schedule", icon: Calculator },
  { key: "operationCostScheduleSummary", report: "sales-operation-cost-schedule-summary", icon: BarChart3 },
];

export default function OperationPlanning() {
  const { project } = useParams();
  const { t } = useTranslation();
  const { setHeader } = useHeader();
  const { doctypeAccess, canReadReport, loading } = useRole();
  const [search, setSearch] = useState("");
  const root = operationPlanningPath(project);
  const rows = [...documents, ...reports].filter((item) =>
    item.doctype ? doctypeAccess.planning?.[item.doctype]?.read : canReadReport(item.report),
  ).map((item) => ({
    ...item,
    label: t(`sales.costAndSchedule.tiles.${item.key}.title`),
    path: item.doctype ? `${root}/${encodeURIComponent(item.doctype)}` : `${root}/reports/${item.report}`,
  })).filter(({ label }) => label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));

  useEffect(() => {
    setHeader({ title: t("operationPlanning.title"), subtitle: project, breadcrumbs: operationPlanningBreadcrumbs(t, project) });
    return () => setHeader({});
  }, [project, setHeader, t]);

  return <DashboardShell>
    <div className="rounded-md border border-border bg-card">
      <div className="flex justify-end p-3">
        <Input type="search" aria-label={t("common.search")} placeholder={t("common.searchPlaceholder")}
          className="w-full sm:max-w-xs" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      <ul className="divide-y divide-border border-t border-border">
        {rows.map(({ key, doctype, icon, label, path }) => {
          const Icon = icon;
          return <li key={key} className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-4">
            <Link to={path} className="flex min-w-0 items-center gap-3 font-semibold hover:text-primary hover:underline">
              <span className="rounded-md bg-primary/10 p-2 text-primary"><Icon aria-hidden="true" className="size-5" /></span>
              <span>{label}</span>
            </Link>
            {!doctype && <Button asChild size="sm" variant="outline"><Link to={path}>{t("operationPlanning.open")}</Link></Button>}
            {doctype && doctypeAccess.planning?.[doctype]?.create && <Button asChild size="sm" variant="outline">
              <Link to={`${path}/new`} aria-label={t("common.createNew", { name: label })}><Plus />{t("operationPlanning.create")}</Link>
            </Button>}
          </li>;
        })}
      </ul>
      {!rows.length && <p className="p-4 text-sm text-muted-foreground">{t(loading ? "common.loading" : "operationPlanning.empty")}</p>}
    </div>
  </DashboardShell>;
}

export function OperationPlanningDocument({ form = false }) {
  const { project, doctype, name } = useParams();
  const { doctypeAccess, loading } = useRole();
  if (loading) return null;
  const access = doctypeAccess.planning?.[doctype];
  if (!documents.some((item) => item.doctype === doctype) || !access?.read || (form && (!name || name === "new") && !access.create)) {
    return <Navigate to={operationPlanningPath(project)} replace />;
  }
  const Page = form ? GenericFormPage : GenericListPage;
  return <Page key={JSON.stringify([project, doctype, name])} planningAccess={access} />;
}
