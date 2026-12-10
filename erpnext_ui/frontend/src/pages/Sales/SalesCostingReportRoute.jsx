import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { get } from "../../services/api";
import { operationPlanningPath } from "../Projects/operationPlanningContext";
import RequireReportAccess from "../../components/RequireReportAccess";

const CustomReportPage = lazy(() => import("../Reports/custom-report/CustomReportPage"));

const REPORT_KEYS = new Set([
  "sales-predesign-cost-variance",
  "sales-predesign-cost-variance-summary",
  "sales-operation-cost-schedule",
  "sales-operation-cost-schedule-summary",
]);
const PROJECT_REPORT_KEYS = new Set([
  "sales-predesign-cost-variance",
  "sales-operation-cost-schedule",
  "sales-operation-cost-schedule-summary",
]);

function ProjectOperationReport({ reportKey, project }) {
  const [context, setContext] = useState(null);
  const { t } = useTranslation();
  useEffect(() => {
    let active = true;
    get(`resource/Project/${encodeURIComponent(project)}`)
      .then(({ data }) => { if (active) setContext({ company: data.company }); })
      .catch((error) => { if (active) setContext({ error: error.message }); });
    return () => { active = false; };
  }, [project]);
  if (context?.error) return <p role="alert" className="m-4 text-sm text-destructive">{context.error}</p>;
  if (!context) return <p role="status" className="m-4 text-sm text-muted-foreground">{t("common.loading")}</p>;
  return <CustomReportPage reportKey={reportKey} project={project} company={context.company} operationPlanning />;
}

export default function SalesCostingReportRoute({ operationPlanning = false }) {
  const { reportKey, project } = useParams();
  const [searchParams] = useSearchParams();
  const company = searchParams.get("company") || "";

  if (operationPlanning && !["sales-operation-cost-schedule", "sales-operation-cost-schedule-summary"].includes(reportKey)) {
    return <Navigate to={operationPlanningPath(project)} replace />;
  }
  if (!REPORT_KEYS.has(reportKey) || (project && !PROJECT_REPORT_KEYS.has(reportKey))) {
    return <Navigate to={project ? `/projects/view/${encodeURIComponent(project)}/planning` : "/projects/planning"} replace />;
  }

  return (
    <RequireReportAccess reportKey={reportKey}>
      <Suspense fallback={null}>
        {operationPlanning ? <ProjectOperationReport key={JSON.stringify([reportKey, project])} reportKey={reportKey} project={project} /> :
        <CustomReportPage key={`${reportKey}:${project || ""}:${company}`} reportKey={reportKey} project={project} company={company} />}
      </Suspense>
    </RequireReportAccess>
  );
}
