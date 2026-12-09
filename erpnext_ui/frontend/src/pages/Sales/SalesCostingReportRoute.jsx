import { lazy, Suspense } from "react";
import { Navigate, useParams, useSearchParams } from "react-router-dom";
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

export default function SalesCostingReportRoute() {
  const { reportKey, project } = useParams();
  const [searchParams] = useSearchParams();
  const company = searchParams.get("company") || "";

  if (!REPORT_KEYS.has(reportKey) || (project && !PROJECT_REPORT_KEYS.has(reportKey))) {
    return <Navigate to={project ? `/projects/view/${encodeURIComponent(project)}/planning` : "/projects/planning"} replace />;
  }

  return (
    <RequireReportAccess reportKey={reportKey}>
      <Suspense fallback={null}>
        <CustomReportPage key={`${reportKey}:${project || ""}:${company}`} reportKey={reportKey} project={project} company={company} />
      </Suspense>
    </RequireReportAccess>
  );
}
