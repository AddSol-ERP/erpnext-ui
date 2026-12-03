import { lazy, Suspense } from "react";
import { Navigate, useParams } from "react-router-dom";
import RequireReportAccess from "../../components/RequireReportAccess";

const CustomReportPage = lazy(() => import("../Reports/custom-report/CustomReportPage"));

const REPORT_KEYS = new Set([
  "sales-predesign-cost-variance",
  "sales-predesign-cost-variance-summary",
  "sales-operation-cost-schedule",
  "sales-operation-cost-schedule-summary",
]);

export default function SalesCostingReportRoute() {
  const { reportKey } = useParams();

  if (!REPORT_KEYS.has(reportKey)) return <Navigate to="/sales/cost-and-schedule" replace />;

  return (
    <RequireReportAccess reportKey={reportKey}>
      <Suspense fallback={null}>
        <CustomReportPage key={reportKey} reportKey={reportKey} />
      </Suspense>
    </RequireReportAccess>
  );
}
