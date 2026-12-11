import { Navigate, useParams } from "react-router-dom";
import GenericFormPage from "../../components/GenericForm";
import GenericListPage from "../../components/GenericList";
import { useRole } from "../../context/RoleContext";

const SCHEDULE = "Operation Schedule Plan";

export default function ProjectPlanningRedirect() {
  const { project } = useParams();
  return <Navigate to={`/projects/view/${encodeURIComponent(project)}`} replace />;
}

export function OperationPlanningDocument({ form = false }) {
  const { project, doctype, name } = useParams();
  const { doctypeAccess, loading } = useRole();
  if (loading) return null;
  const access = doctypeAccess.planning?.[SCHEDULE];
  if (doctype !== SCHEDULE || !access?.read || (form && name === "new" && !access.create)) {
    return <ProjectPlanningRedirect />;
  }
  const Page = form ? GenericFormPage : GenericListPage;
  return <Page key={JSON.stringify([project, doctype, name])} planningAccess={access} />;
}
