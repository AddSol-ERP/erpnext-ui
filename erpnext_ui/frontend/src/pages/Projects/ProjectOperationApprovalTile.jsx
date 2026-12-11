import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ClipboardCheck } from "lucide-react";
import { useRole } from "../../context/RoleContext";
import { get } from "../../services/api";

export default function ProjectOperationApprovalTile({ project }) {
  const { t } = useTranslation();
  const { doctypeAccess } = useRole();
  const allowed = Boolean(doctypeAccess.capabilities?.operation_approvals);
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!allowed || !project) return;
    let active = true;
    get("method/erpnext_ui.api.get_pending_operation_approvals", { scope: "mine", project })
      .then((response) => { if (active) setResult({ project, count: (response.message || []).length }); })
      .catch(() => { if (active) setResult({ project, count: null }); });
    return () => { active = false; };
  }, [allowed, project]);
  if (!allowed) return null;
  const count = result?.project === project ? result.count : null;
  return <Link to={`/projects/view/${encodeURIComponent(project)}/operation-approvals`} className="space-y-3 rounded-none bg-card p-4 ring-1 ring-border transition-shadow hover:ring-primary/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
    <div className="flex items-center gap-2 font-semibold text-primary"><ClipboardCheck className="size-4" />{t("approvals.operationApprovals")}</div>
    <p className="text-sm text-muted-foreground">{t("approvals.operationApprovalsDescription")}{count != null && ` · ${count} ${t("approvals.pending")}`}</p>
  </Link>;
}
