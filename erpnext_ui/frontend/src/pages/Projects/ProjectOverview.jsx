import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CalendarRange, ClipboardList, Factory, Layers, Package, ShoppingCart, Truck } from "lucide-react";
import { get } from "../../services/api";
import { useHeader } from "../../context/HeaderContext";
import DashboardShell from "../../components/dashboard/DashboardShell";
import { Button } from "@/components/ui/button";
import { projectDocumentKinds } from "./projectDocuments";

const ICONS = { plans: CalendarRange, orders: Factory, boms: Layers, requests: ClipboardList, purchase_orders: ShoppingCart, receipts: Package, stock: Truck };
export default function ProjectOverview() {
  const { project } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setHeader } = useHeader();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    get("method/erpnext_ui.project_dashboard.dashboard", { project }).then((response) => { if (active) setData(response.message); }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [project]);
  useEffect(() => {
    setHeader({ title: data?.project?.project_name || project, subtitle: data ? `${data.project.company} · ${project}` : t("projects.overview"), breadcrumbs: [{ label: t("common.home"), path: "/" }, { label: t("projects.title"), path: "/projects" }, { label: data?.project?.project_name || project }], actions: data ? [{ label: t("projects.edit"), variant: "btn-outline-secondary", onClick: () => navigate(`/projects/Project/${encodeURIComponent(project)}`) }] : [] });
    return () => setHeader({});
  }, [data, project, setHeader, t, navigate]);
  const root = `/projects/view/${encodeURIComponent(project)}`;
  const tiles = Object.entries(data?.statistics || {});

  return <DashboardShell>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {!data && !error && <p>{t("common.loading")}</p>}
    {data && <>
      <dl className="grid gap-4 border-b border-border/60 pb-4 sm:grid-cols-2 lg:grid-cols-4">{[[t("projects.activity"), t(data.project.is_active === "Yes" ? "projects.active" : "projects.inactive")], [t("common.status"), data.project.status], [t("projects.completion"), `${Number(data.project.percent_complete || 0).toFixed(0)}%`], [t("projects.due"), data.project.expected_end_date || "—"]].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 text-sm font-medium">{value}</dd></div>)}</dl>
      <div className="flex flex-wrap gap-2">{data.statistics.boms?.can_create && <Button variant="outline" onClick={() => navigate(`${root}/bom/create`)}>{t("manufacturing.createBom")}</Button>}{data.statistics.plans?.can_create && <Button variant="outline" onClick={() => navigate(`${root}/manufacturing`)}>{t("projects.startPlanning")}</Button>}{data.statistics.requests?.can_create && <><Button variant="outline" onClick={() => navigate("/store/material-request/purpose/purchase/new", { state: { project, company: data.project.company } })}>{t("projects.newPurchaseRequest")}</Button><Button variant="outline" onClick={() => navigate("/store/material-request/purpose/transfer/new", { state: { project, company: data.project.company } })}>{t("projects.newTransferRequest")}</Button></>}</div>
      <p className="text-xs text-muted-foreground">{t("projects.visibleStatistics")}</p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{tiles.map(([key, stats]) => { const Icon = ICONS[key]; return <section key={key} className="space-y-3 rounded-md bg-card p-4 ring-1 ring-border"><button type="button" className="flex w-full items-center gap-2 text-start font-semibold text-primary hover:underline" onClick={() => navigate(`${root}/documents/${key}`)}><Icon className="size-4" />{t(projectDocumentKinds[key].label)}</button><p className="text-sm text-muted-foreground">{t("projects.visibleCount", { total: stats.total })}</p><div className="flex flex-wrap gap-1">{Object.entries(stats.statuses || {}).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([status, count]) => <button key={status} type="button" className="rounded-full bg-muted px-2 py-1 text-xs hover:bg-primary/10 hover:text-primary" onClick={() => navigate(`${root}/documents/${key}?status=${encodeURIComponent(status)}`)}>{status} · {count}</button>)}</div></section>; })}</div>
    </>}
  </DashboardShell>;
}
