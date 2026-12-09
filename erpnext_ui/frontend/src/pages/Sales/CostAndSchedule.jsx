import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useHeader } from "../../context/HeaderContext";
import { useRole } from "../../context/RoleContext";
import DashboardShell from "../../components/dashboard/DashboardShell";
import ModuleGrid from "../../components/dashboard/ModuleGrid";
import Section from "../../components/Section";
import { createTileNav } from "../../lib/tileNav";
import { doctypeSlug } from "../../lib/deskUrl";
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  ClipboardList,
  Layers,
  Settings2,
  Users,
  Wrench,
} from "lucide-react";

const DOCUMENTS = [
  { key: "predesignCost", icon: ClipboardList, route: "/sales/PreDesign Cost", createRoute: "/sales/PreDesign Cost/new" },
  { key: "operationSchedulePlan", icon: CalendarDays, route: "/sales/Operation Schedule Plan", createRoute: "/sales/Operation Schedule Plan/new" },
];

const MASTERS = [
  { key: "costHead", icon: Layers, route: "/sales/Cost Head", createRoute: "/sales/Cost Head/new" },
  { key: "operationHead", icon: Wrench, route: "/sales/Operation Head", createRoute: "/sales/Operation Head/new" },
  { key: "resourceType", icon: Settings2, route: "/sales/Resource Type", createRoute: "/sales/Resource Type/new" },
  { key: "outsourcedTeam", icon: Users, route: "/sales/Outsourced Team", createRoute: "/sales/Outsourced Team/new" },
  { key: "predesignCostSettings", icon: Settings2, route: "/sales/PreDesign Cost Settings", externalRoute: `/app/${doctypeSlug("PreDesign Cost Settings")}` },
];

const REPORTS = [
  { key: "predesignCostVariance", icon: BarChart3, reportKey: "sales-predesign-cost-variance" },
  { key: "predesignCostVarianceSummary", icon: BarChart3, reportKey: "sales-predesign-cost-variance-summary" },
  { key: "operationCostSchedule", icon: BarChart3, reportKey: "sales-operation-cost-schedule" },
  { key: "operationCostScheduleSummary", icon: BarChart3, reportKey: "sales-operation-cost-schedule-summary" },
  { key: "itemsWithoutCostHead", icon: BarChart3, reportKey: "sales-items-without-cost-head", deskRoute: "/app/query-report/Items%20Without%20Cost%20Head" },
  { key: "operationHeadBackfill", icon: BarChart3, reportKey: "sales-operation-head-backfill", deskRoute: "/app/query-report/Operation%20Head%20Backfill" },
];

const HELP = [
  {
    key: "planningUserManual",
    icon: BookOpen,
    route: "/app/sales-costing-user-manual",
    externalRoute: "/app/sales-costing-user-manual",
  },
];

export default function CostAndSchedule() {
  const navigate = useNavigate();
  const { project } = useParams();
  const [searchParams] = useSearchParams();
  const projectCompany = searchParams.get("company") || "";
  const { t } = useTranslation();
  const { setHeader } = useHeader();
  const { canReadReport } = useRole();
  const handleTileClick = createTileNav(navigate);
  const openTile = (tile, isCreate) => {
    if (!isCreate && tile.externalRoute) {
      window.open(tile.externalRoute, "_blank", "noopener,noreferrer");
      return;
    }
    handleTileClick(tile, isCreate);
  };
  const projectQuery = project ? `?project=${encodeURIComponent(project)}` : "";
  const documents = DOCUMENTS.map((item) => ({
    ...item,
    route: project ? `${item.route}${projectQuery}` : item.route,
    createRoute: project ? `${item.createRoute}${projectQuery}` : item.createRoute,
    titleKey: `sales.costAndSchedule.tiles.${item.key}.title`,
    descriptionKey: `sales.costAndSchedule.tiles.${item.key}.description`,
  }));
  const masters = MASTERS.map((item) => ({
    ...item,
    titleKey: `sales.costAndSchedule.tiles.${item.key}.title`,
    descriptionKey: `sales.costAndSchedule.tiles.${item.key}.description`,
  }));
  const reports = REPORTS.filter(({ key, reportKey }) => canReadReport(reportKey) && (!project || !["predesignCostVarianceSummary", "itemsWithoutCostHead", "operationHeadBackfill"].includes(key))).map((item) => ({
    ...item,
    route: project
      ? `/projects/view/${encodeURIComponent(project)}/planning/reports/${item.reportKey}${projectCompany ? `?company=${encodeURIComponent(projectCompany)}` : ""}`
      : `/projects/planning/reports/${item.reportKey}`,
    titleKey: `sales.costAndSchedule.tiles.${item.key}.title`,
    descriptionKey: `sales.costAndSchedule.tiles.${item.key}.description`,
  }));
  const help = HELP.map((item) => ({
    ...item,
    titleKey: `sales.costAndSchedule.tiles.${item.key}.title`,
    descriptionKey: `sales.costAndSchedule.tiles.${item.key}.description`,
  }));

  useEffect(() => {
    setHeader({
      title: t("projects.planningHubTitle"),
      subtitle: t("projects.planningHubSubtitle"),
      breadcrumbs: [
        { label: t("common.home"), path: "/" },
        { label: t("projects.title"), path: "/projects" },
        ...(project ? [{ label: project, path: `/projects/view/${encodeURIComponent(project)}` }] : []),
        { label: t("projects.planningHubTitle") },
      ],
    });
    return () => setHeader({});
  }, [project, projectCompany, setHeader, t]);

  return (
    <DashboardShell>
      <Section title={t("sales.costAndSchedule.documents")}>
        <ModuleGrid items={documents} onClick={handleTileClick} cols={2} />
      </Section>
      <Section title={t("sales.costAndSchedule.masters")}>
        <ModuleGrid items={masters} onClick={openTile} cols={2} />
      </Section>
      {reports.length > 0 && <Section title={t("sales.costAndSchedule.reports")}>
        <ModuleGrid
          items={reports}
          onClick={(tile) => {
            if (tile.deskRoute) window.open(tile.deskRoute, "_blank", "noopener,noreferrer");
            else navigate(tile.route);
          }}
          cols={2}
        />
      </Section>}
      <Section title={t("sales.costAndSchedule.help")}>
        <ModuleGrid items={help} onClick={openTile} cols={2} />
      </Section>
    </DashboardShell>
  );
}
