import { useParams } from "react-router-dom";
import RequireReportAccess from "../../../components/RequireReportAccess";
import { isAllowedManufacturingDoctype } from "./allowedDoctypes";

// A typed hash URL must not turn this hub into an arbitrary DocType editor.
export default function DocumentGuard({ children }) {
  const { doctype } = useParams();
  if (!isAllowedManufacturingDoctype(doctype)) return null;
  return <RequireReportAccess reportKey="manufacturing">{children}</RequireReportAccess>;
}
