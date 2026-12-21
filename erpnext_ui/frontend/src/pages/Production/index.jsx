import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight, ClipboardList, Cog, Factory, PackageCheck, Play } from "lucide-react";
import { useRole } from "../../context/RoleContext";
import { useHeader } from "../../context/HeaderContext";
import DashboardShell from "../../components/dashboard/DashboardShell";
import { Button } from "@/components/ui/button";
import { get } from "../../services/api";
import { TAB_KEYS, JOB_CARD_TABS, WORK_ORDER_TABS } from "./actions";
import StartWorkModal from "./StartWorkModal";
import JobCardPreviewModal from "./job-cards/JobCardPreviewModal";
const SECTIONS = [
  { doctype: "Work Order", title: "production.workOrders", subtitle: "production.workOrdersSubtitle", path: "/production/work-order", statuses: WORK_ORDER_TABS, icon: ClipboardList },
  { doctype: "Job Card", title: "production.jobCards", subtitle: "production.jobCardsSubtitle", path: "/production/job-cards", statuses: JOB_CARD_TABS, icon: Cog },
];
const LABELS = { ongoing: "production.tabOngoing", waiting: "production.tabWaiting", completed: "production.tabCompleted" };
export default function ProductionDashboard() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setHeader } = useHeader();
  const { canReadReport, userRoles } = useRole();
  const [approvalCount, setApprovalCount] = useState(null);
  const [cuttingReady, setCuttingReady] = useState(false);
  const [counts, setCounts] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [startOpen, setStartOpen] = useState(false);
  const [reviewJob, setReviewJob] = useState(null);
  const [startProject, setStartProject] = useState("");
  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    get("method/erpnext_ui.api.get_pending_operation_approvals", { scope: "mine" }).then((result) => setApprovalCount((result.message || []).length)).catch(() => setApprovalCount(null));
    try {
      const entries = await Promise.all(SECTIONS.map(async (section) => {
        const totals = await Promise.all(TAB_KEYS.map(async (key) => {
          const result = await get("method/frappe.client.get_count", {
            doctype: section.doctype,
            filters: JSON.stringify([["docstatus", "!=", 2], ["status", "in", section.statuses[key]]]),
          });
          return [key, Number(result.message) || 0];
        }));
        return [section.doctype, Object.fromEntries(totals)];
      }));
      setCounts(Object.fromEntries(entries));
    } catch (e) { setError(e); } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    let active = true;
    get("method/erpnext_ui.api.get_cutting_plan_capability")
      .then((result) => { if (active) setCuttingReady(!!result.message?.available); })
      .catch(() => { if (active) setCuttingReady(false); });
    return () => { active = false; };
  }, []);
  // Permission checks resolve to primitives HERE so the setHeader effect below
  // can depend on them. Depending on `canReadReport` itself would re-run the
  // effect on every RoleProvider render (fresh closure each time) and, since
  // setHeader replaces header state, loop forever — the docRef rule from
  // AGENTS.md §6: volatile context values are read outside the effect, not
  // listed as its deps.
  const canManufacturing = canReadReport("manufacturing");
  const isOpsManager = Boolean(
    userRoles?.some((role) => ["Manufacturing Manager", "System Manager"].includes(role)),
  );
  useEffect(() => {
    // Page actions belong in the docked bottom PageToolbar per the shell
    // contract (AppShell.jsx:514-525) — this hub used to render an inline
    // `justify-end` button row, the one screen whose actions sat in the page
    // body instead of the toolbar.
    const outline = "btn-outline-secondary";
    const actions = [
      {
        label: approvalCount !== null
          ? `${t("production.myApprovals")} (${approvalCount})`
          : t("production.myApprovals"),
        variant: outline,
        onClick: () => navigate("/production/operation-approvals"),
      },
      ...(canManufacturing
        ? [{
            label: t("production.cuttingPlans"),
            variant: outline,
            disabled: !cuttingReady,
            title: !cuttingReady ? t("production.cuttingPlanUnavailable") : undefined,
            onClick: () => navigate("/production/Cutting%20Plan"),
          }]
        : []),
      ...(isOpsManager
        ? [
            { label: t("production.operations"), variant: outline, onClick: () => navigate("/production/Operation") },
            { label: t("production.approvalPerspectives"), variant: outline, onClick: () => navigate("/production/UI%20Operation%20Approval%20Perspective") },
            { label: t("production.approvalInstructions"), variant: outline, onClick: () => navigate("/production/UI%20Operation%20Approval%20Instruction") },
          ]
        : []),
      ...(canManufacturing
        ? [{ label: t("projects.title"), variant: outline, onClick: () => navigate("/projects") }]
        : []),
      { label: t("production.startWork"), icon: Play, onClick: () => { setStartProject(""); setStartOpen(true); } },
      { label: t("common.refresh"), variant: outline, disabled: loading, onClick: loadData },
    ];
    setHeader({
      title: t("nav.production"),
      subtitle: t("production.subtitle"),
      breadcrumbs: [
        { label: t("common.home"), path: "/" }, { label: t("nav.production") },
      ],
      actions,
    });
    return () => setHeader({});
  }, [setHeader, t, approvalCount, cuttingReady, loading, canManufacturing, isOpsManager, navigate, loadData]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadData();
  }, [loadData]);
  return <DashboardShell>
    <StartWorkModal show={startOpen} project={startProject} onClose={() => setStartOpen(false)} onStarted={() => { setStartOpen(false); loadData(); }} onReviewJobCard={(card, project) => { setStartProject(project); setStartOpen(false); setReviewJob(card); }} onReviewWorkOrder={(order) => { setStartOpen(false); navigate(`/projects/view/${encodeURIComponent(order.project)}/work-order/${encodeURIComponent(order.name)}/review?transfer=1`); }} />
    {reviewJob && <JobCardPreviewModal show doc={reviewJob} onClose={() => { setReviewJob(null); setStartOpen(true); }} onBack onSuccess={loadData} />}
    {error && <div role="alert" className="border border-border bg-card p-3 text-sm">{t("production.loadFailed")} <Button size="sm" variant="outline" onClick={loadData}>{t("common.retry")}</Button></div>}
    <div className="grid gap-2 md:grid-cols-2">
      {SECTIONS.map((section) => {
        const Icon = section.icon;
        return <section key={section.doctype} className="border border-border bg-card p-3">
          <button type="button" className="flex w-full items-center gap-2.5 text-start" onClick={() => navigate(section.path)}>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="size-5" /></span>
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{t(section.title)}</span><span className="block text-xs text-muted-foreground">{t(section.subtitle)}</span></span>
            <ArrowRight className="size-4 text-primary rtl:rotate-180" />
          </button>
          <div className="mt-2 grid grid-cols-3 gap-1 border-t border-border/60 pt-2">
            {TAB_KEYS.map((key) => <button key={key} type="button" onClick={() => navigate(`${section.path}?tab=${key}`)} className="rounded-md px-2 py-1 text-start transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
              <span className="block text-lg font-semibold tabular-nums leading-tight">{loading ? "…" : error ? "—" : counts[section.doctype]?.[key] ?? 0}</span>
              <span className="text-xs text-muted-foreground">{t(LABELS[key])}</span>
            </button>)}
          </div>
        </section>;
      })}
      <section className="border border-border bg-card p-3">
        <button type="button" className="flex w-full items-center gap-2.5 text-start" onClick={() => navigate("/production/finished-goods")}>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><PackageCheck className="size-5" /></span>
          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{t("finishedGoods.title")}</span><span className="block text-xs text-muted-foreground">{t("finishedGoods.subtitle")}</span></span>
          <ArrowRight className="size-4 text-primary rtl:rotate-180" />
        </button>
      </section>
      <section className="border border-border bg-card p-3">
        <button type="button" className="flex w-full items-center gap-2.5 text-start" onClick={() => navigate("/production/workstations")}>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Factory className="size-5" /></span>
          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{t("production.workstationsTitle")}</span><span className="block text-xs text-muted-foreground">{t("production.workstationsHelp")}</span></span>
          <ArrowRight className="size-4 text-primary rtl:rotate-180" />
        </button>
      </section>
    </div>
    {!loading && !error && <div className="border border-border bg-card px-3 py-2 text-xs text-muted-foreground">{t("production.overviewAnalysis", {
      orders: counts["Work Order"]?.ongoing || 0, jobs: counts["Job Card"]?.ongoing || 0,
      waitingOrders: counts["Work Order"]?.waiting || 0, waitingJobs: counts["Job Card"]?.waiting || 0,
    })}</div>}
  </DashboardShell>;
}
