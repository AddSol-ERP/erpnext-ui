import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { useHeader } from "../../context/HeaderContext";
import { useRole } from "../../context/RoleContext";
import DashboardShell from "../../components/dashboard/DashboardShell";
import ModuleGrid from "../../components/dashboard/ModuleGrid";
import Section from "../../components/Section";
import { createTileNav } from "../../lib/tileNav";
import { ClipboardList, CalendarDays, Layers, Wrench, BarChart3 } from "lucide-react";

const DOCUMENTS = [
  { key: "predesignCost", icon: ClipboardList, route: "/sales/PreDesign Cost", createRoute: "/sales/PreDesign Cost/new" },
  { key: "operationSchedulePlan", icon: CalendarDays, route: "/sales/Operation Schedule Plan", createRoute: "/sales/Operation Schedule Plan/new" },
];

const MASTERS = [
  { key: "costHead", icon: Layers, route: "/sales/Cost Head", createRoute: "/sales/Cost Head/new" },
  { key: "operationHead", icon: Wrench, route: "/sales/Operation Head", createRoute: "/sales/Operation Head/new" },
];

const REPORTS = [
  { key: "predesignCostVariance", icon: BarChart3, reportKey: "sales-predesign-cost-variance" },
  { key: "predesignCostVarianceSummary", icon: BarChart3, reportKey: "sales-predesign-cost-variance-summary" },
  { key: "operationCostSchedule", icon: BarChart3, reportKey: "sales-operation-cost-schedule" },
  { key: "operationCostScheduleSummary", icon: BarChart3, reportKey: "sales-operation-cost-schedule-summary" },
];

export default function CostAndSchedule() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { setHeader } = useHeader();
  const { hasApp, canReadReport } = useRole();
  const handleTileClick = createTileNav(navigate);
  const documents = DOCUMENTS.map((item) => ({
    ...item,
    titleKey: `sales.costAndSchedule.tiles.${item.key}.title`,
    descriptionKey: `sales.costAndSchedule.tiles.${item.key}.description`,
  }));
  const masters = MASTERS.map((item) => ({
    ...item,
    titleKey: `sales.costAndSchedule.tiles.${item.key}.title`,
    descriptionKey: `sales.costAndSchedule.tiles.${item.key}.description`,
  }));
  const reports = REPORTS.filter(({ reportKey }) => canReadReport(reportKey)).map((item) => ({
    ...item,
    route: `/sales/cost-and-schedule/reports/${item.reportKey}`,
    titleKey: `sales.costAndSchedule.tiles.${item.key}.title`,
    descriptionKey: `sales.costAndSchedule.tiles.${item.key}.description`,
  }));

  useEffect(() => {
    setHeader({
      title: t("sales.tiles.costAndSchedule.title"),
      subtitle: t("sales.tiles.costAndSchedule.description"),
      breadcrumbs: [
        { label: t("common.home"), path: "/" },
        { label: t("sales.header.title"), path: "/sales" },
        { label: t("sales.tiles.costAndSchedule.title") },
      ],
    });
    return () => setHeader({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!hasApp("addsol_sales_costing")) return null;

  return (
    <DashboardShell>
      <Section title={t("sales.costAndSchedule.documents")}>
        <ModuleGrid items={documents} onClick={handleTileClick} cols={2} />
      </Section>
      <Section title={t("sales.costAndSchedule.masters")}>
        <ModuleGrid items={masters} onClick={handleTileClick} cols={2} />
      </Section>
      {reports.length > 0 && <Section title={t("sales.costAndSchedule.reports")}>
        <ModuleGrid items={reports} onClick={(tile) => navigate(tile.route)} cols={2} />
      </Section>}
    </DashboardShell>
  );
}
