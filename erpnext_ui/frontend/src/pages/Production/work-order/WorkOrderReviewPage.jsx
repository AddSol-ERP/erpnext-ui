import { useMemo } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import WorkOrderPreviewModal from "./WorkOrderPreviewModal";

export default function WorkOrderReviewPage() {
  const { name, project } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const doc = useMemo(() => ({ name }), [name]);
  return <WorkOrderPreviewModal pageMode show doc={doc} projectContext={project} startInTransfer={params.get("transfer") === "1"} onClose={() => project ? navigate(`/projects/view/${encodeURIComponent(project)}/manufacturing?step=orders`) : navigate("/production/work-order")} />;
}
