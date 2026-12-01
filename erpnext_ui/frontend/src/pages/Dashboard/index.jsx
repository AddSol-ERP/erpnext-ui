import { useNavigate } from "react-router-dom";
import { useHeader } from "../../context/HeaderContext";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CheckSquare,
  ClipboardCheck,
  Cog,
  Package,
  Inbox,
  ShieldCheck,
  Users,
  ShoppingCart,
  Truck,
  UserCheck,
  BarChart3,
  FolderKanban,
} from "lucide-react";
import DashboardShell from "../../components/dashboard/DashboardShell";
import MyTodos from "./MyTodos";
import StatRow from "../../components/dashboard/StatRow";
import ModuleGrid from "../../components/dashboard/ModuleGrid";
import StatCard from "../../components/StatCard";
import { get } from "../../services/api";
import { getApprovalQueues } from "../../lib/approvalQueues";
import { useRole } from "../../context/RoleContext";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

const MODULE_DEFS = [
  { key: "projects", icon: FolderKanban, route: "/projects", moduleKey: "Projects" },
  {
    key: "approvals",
    icon: CheckSquare,
    route: "/approvals",
    highlight: true,
    moduleKey: "Approvals",
  },
  { key: "production", icon: Cog, route: "/production", moduleKey: "Production" },
  { key: "store", icon: Package, route: "/store", moduleKey: "Stock" },
  { key: "quality", icon: ShieldCheck, route: "/quality", moduleKey: "Quality" },
  { key: "hr", icon: Users, route: "/hr", moduleKey: "HR" },
  { key: "sales", icon: ShoppingCart, route: "/sales", moduleKey: "Sales" },
  { key: "purchase", icon: Truck, route: "/purchase", moduleKey: "Purchase" },
  // Employee Self Service covers leave, attendance requests, expense claims,
  // overtime, payslips and tasks. There was a second tile here pointing at
  // /requests with the SAME moduleKey ("ESS") -- two tiles, one module, which
  // is what made the old split look like two separate features.
  { key: "ess", icon: UserCheck, route: "/ess", moduleKey: "ESS" },
  { key: "reports", icon: BarChart3, route: "/reports", moduleKey: "Reports" },
];

const STAT_DEFS = [
  { key: "openRequests", labelKey: "dashboard.openRequests", icon: Inbox },
  { key: "activeJobs", labelKey: "dashboard.activeJobs", icon: Cog },
  { key: "qcPending", labelKey: "dashboard.qcPending", icon: ShieldCheck },
];

export default function Dashboard() {
  const navigate = useNavigate();
  const { setHeader } = useHeader();
  const { hasModuleAccess, doctypeAccess } = useRole();
  const canViewOperationApprovals = Boolean(doctypeAccess.capabilities?.operation_approvals);
  const [operationApprovalCount, setOperationApprovalCount] = useState(null);
  const { t } = useTranslation();
  const [counts, setCounts] = useState({
    pendingApprovals: 0,
    openRequests: 0,
    activeJobs: 0,
    qcPending: 0,
  });

  const fetchCounts = async () => {
    try {
      // The approval badge is the SUM the Approvals hub shows, from the server:
      // `status == "Pending"` on Purchase Order is a value ERPNext never writes
      // (a PO awaiting approval sits in `workflow_state == "Waiting For
      // Approval"`), so the card read zero however many documents were waiting.
      const [queues, openRequests, activeJobs, qcPending] = await Promise.all([
        getApprovalQueues(),
        get("method/frappe.client.get_count", {
          doctype: "Expense Claim",
          filters: JSON.stringify({ status: "Open" }),
        }),
        get("method/frappe.client.get_count", {
          doctype: "Job Card",
          filters: JSON.stringify({ status: "Open" }),
        }),
        get("method/frappe.client.get_count", {
          doctype: "Quality Inspection",
          filters: JSON.stringify({ status: "Pending" }),
        }),
      ]);

      setCounts({
        pendingApprovals: queues.totalPending,
        openRequests: openRequests.message || 0,
        activeJobs: activeJobs.message || 0,
        qcPending: qcPending.message || 0,
      });
    } catch (error) {
      console.error("Failed to fetch counts:", error);
    }
  };

  useEffect(() => {
    setHeader({
      title: t("dashboard.title"),
      subtitle: t("dashboard.subtitle"),
      breadcrumbs: [{ label: t("common.home"), path: "/" }],
    });

    // fetchCounts only setStates after awaited API responses.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchCounts();

    return () => setHeader({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!canViewOperationApprovals) return undefined;
    let cancelled = false;
    get("method/erpnext_ui.api.get_pending_operation_approvals", { scope: "mine" })
      .then((result) => { if (!cancelled) setOperationApprovalCount((result.message || []).length); })
      .catch(() => { if (!cancelled) setOperationApprovalCount(null); });
    return () => { cancelled = true; };
  }, [canViewOperationApprovals]);

  const modules = MODULE_DEFS.filter((m) => hasModuleAccess(m.moduleKey)).map(
    (m) => ({
      ...m,
      titleKey: m.key === "projects" ? "projects.title" : `modules.${m.key}.title`,
      descriptionKey: m.key === "projects" ? "projects.subtitle" : `modules.${m.key}.description`,
    }),
  );

  const approvals = modules.find((m) => m.highlight);
  const others = modules.filter((m) => !m.highlight);

  return (
    <DashboardShell>

      {approvals && counts.pendingApprovals > 0 && (
        <Card
          className="cursor-pointer rounded-none transition-all hover:-translate-y-0.5 hover:shadow-lg hover:shadow-primary/10 hover:ring-primary/40"
          onClick={() => navigate(approvals.route)}
        >
          <CardContent className="flex items-center justify-between gap-3 p-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-500">
                <approvals.icon className="size-5" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">
                  {t(approvals.titleKey)}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {t(approvals.descriptionKey)}
                </div>
              </div>
            </div>

            <Badge
              variant="outline"
              className="shrink-0 bg-destructive/15 px-2 py-0.5 text-xs text-destructive ring-destructive/30"
            >
              {counts.pendingApprovals}
            </Badge>
          </CardContent>
        </Card>
      )}

      {canViewOperationApprovals && (
        <button type="button" onClick={() => navigate("/production/operation-approvals")} className="flex w-full items-center justify-between gap-3 rounded-none border border-border bg-card p-3 text-start transition-all hover:-translate-y-0.5 hover:shadow-lg hover:shadow-primary/10 focus-visible:outline-2 focus-visible:outline-ring">
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><ClipboardCheck className="size-5" /></span>
            <span className="min-w-0"><span className="block truncate text-sm font-semibold">{t("approvals.operationApprovals")}</span><span className="block text-xs text-muted-foreground">{t("approvals.operationApprovalsDescription")}</span></span>
          </span>
          <Badge variant="outline" className="shrink-0 tabular-nums">{operationApprovalCount === null ? "—" : operationApprovalCount} {t("approvals.pending")}</Badge>
        </button>
      )}

      <MyTodos />

      <section className="space-y-2" aria-labelledby="dashboard-overview-heading">
        <h2
          id="dashboard-overview-heading"
          className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground"
        >
          {t("dashboard.atAGlance")}
        </h2>
        <StatRow>
          {STAT_DEFS.map((s) => (
            <StatCard
              key={s.key}
              value={counts[s.key]}
              label={t(s.labelKey)}
              icon={s.icon}
            />
          ))}
        </StatRow>
      </section>

      {others.length > 0 && (
        <section
          className="space-y-3 border-t border-border/70 pt-4 md:pt-6"
          aria-labelledby="dashboard-modules-heading"
        >
          <h2
            id="dashboard-modules-heading"
            className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground"
          >
            {t("dashboard.modulesTitle")}
          </h2>
          <ModuleGrid items={others} onClick={(tile) => navigate(tile.route)} mobileCols={2} />
        </section>
      )}
    </DashboardShell>
  );
}
