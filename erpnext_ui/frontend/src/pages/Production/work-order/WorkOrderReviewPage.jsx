import { useCallback, useEffect, useMemo } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import { useHeader } from "../../../context/HeaderContext";
import WorkOrderPreviewModal from "./WorkOrderPreviewModal";

export default function WorkOrderReviewPage() {
  const { name, project } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { setHeader, setShellMode } = useHeader();
  const doc = useMemo(() => ({ name }), [name]);
  const back = useCallback(() => project ? navigate(`/projects/view/${encodeURIComponent(project)}/manufacturing?step=orders`) : navigate("/production/work-order"), [navigate, project]);
  useEffect(() => {
    setShellMode("tabbed-form");
    return () => setShellMode("default");
  }, [setShellMode]);
  useEffect(() => {
    const breadcrumbs = project ? [
      { label: t("common.home"), path: "/" },
      { label: t("projects.title"), path: "/projects" },
      { label: project, path: `/projects/view/${encodeURIComponent(project)}` },
      { label: t("projects.planning"), path: `/projects/view/${encodeURIComponent(project)}/manufacturing?step=orders` },
      { label: name },
    ] : [
      { label: t("common.home"), path: "/" },
      { label: t("nav.production"), path: "/production" },
      { label: t("production.workOrders"), path: "/production/work-order" },
      { label: name },
    ];
    setHeader({ title: t("production.workOrderTitle", { name }), breadcrumbs, actions: [{ label: t("common.back"), icon: ArrowLeft, variant: "btn-outline-secondary", onClick: back }] });
    return () => setHeader({});
  }, [setHeader, t, project, name, back]);
  return <WorkOrderPreviewModal pageMode show doc={doc} projectContext={project} startInTransfer={params.get("transfer") === "1"} onClose={back} />;
}
