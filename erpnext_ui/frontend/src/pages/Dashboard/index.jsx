import ActionTile from "../../components/ActionTile";
import Section from "../../components/Section";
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

      {/*
        Both approval leads are ordinary ActionTiles: they were two separate
        hand-rolled cards (one a Card, one a raw <button>) duplicating the tile
        this hub already renders sixteen of, so they drifted in radius, hover
        and focus behaviour. badgeTone keeps "0 pending" from reading as an
        alarm while >0 still uses the danger tint.
      */}
      {approvals && counts.pendingApprovals > 0 && (
        <ActionTile
          tile={{
            key: approvals.key || approvals.route,
            icon: approvals.icon,
            titleKey: approvals.titleKey,
            descriptionKey: approvals.descriptionKey,
            badge: counts.pendingApprovals,
          }}
          onClick={() => navigate(approvals.route)}
        />
      )}

      {canViewOperationApprovals && (
        <ActionTile
          tile={{
            key: "operation-approvals",
            icon: ClipboardCheck,
            titleKey: "approvals.operationApprovals",
            descriptionKey: "approvals.operationApprovalsDescription",
            badge:
              operationApprovalCount === null
                ? "—"
                : `${operationApprovalCount} ${t("approvals.pending")}`,
            badgeTone: operationApprovalCount > 0 ? "danger" : "muted",
          }}
          onClick={() => navigate("/production/operation-approvals")}
        />
      )}

      <MyTodos />

      <Section
        title={t("dashboard.atAGlance")}
        as="h2"
        titleId="dashboard-overview-heading"
      >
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
      </Section>

      {others.length > 0 && (
        <Section
          className="border-t border-border/70 pt-4 md:pt-6"
          title={t("dashboard.modulesTitle")}
          as="h2"
          titleId="dashboard-modules-heading"
        >
          <ModuleGrid items={others} onClick={(tile) => navigate(tile.route)} mobileCols={2} />
        </Section>
      )}
    </DashboardShell>
  );
}
