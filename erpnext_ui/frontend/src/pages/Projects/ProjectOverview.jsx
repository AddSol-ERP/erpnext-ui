import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CalendarRange, Layers, Pencil } from "lucide-react";
import { useHeader } from "../../context/HeaderContext";
import { get } from "../../services/api";
import DashboardShell from "../../components/dashboard/DashboardShell";
import ModuleGrid from "../../components/dashboard/ModuleGrid";
import DataTable from "../../components/List/DataTable";
import { StatusBadge } from "../../components/List/StatusBadge";
import { statusTone } from "../../components/List/statusTones";
import { Button } from "@/components/ui/button";
import WorkOrderProgressDrawer from "./WorkOrderProgressDrawer";
import JobCardProgressDialog from "../Production/job-cards/JobCardProgressDialog";
import JobCardPreviewModal from "../Production/job-cards/JobCardPreviewModal";

export default function ProjectOverview() {
  const { project } = useParams();
  return <Overview key={project} project={project} />;
}
function Overview({ project }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setHeader } = useHeader();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [progressOrder, setProgressOrder] = useState(null);
  const [selectedJob, setSelectedJob] = useState(null);
  useEffect(() => {
    let active = true;
    get("method/erpnext_ui.api.get_project_manufacturing", { project })
      .then((res) => { if (active) setData(res.message); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [project]);
  useEffect(() => {
    setHeader({ title: data?.project.project_name || project, subtitle: data ? `${data.project.company} · ${project}` : t("projects.overview"), breadcrumbs: [
      { label: t("common.home"), path: "/" }, { label: t("projects.title"), path: "/projects" }, { label: data?.project.project_name || project },
    ], actions: data ? [{ label: t("projects.edit"), icon: Pencil, variant: "btn-outline-secondary", onClick: () => navigate(`/projects/Project/${encodeURIComponent(project)}`) }] : [] });
    return () => setHeader({});
  }, [data, project, setHeader, t, navigate]);
  const manufacturing = `/projects/view/${encodeURIComponent(project)}/manufacturing`;
  const visibleWorkOrders = (data?.work_orders || []).filter((order) => Number(order.docstatus) !== 2);
  const projectBoms = [...(data?.draft_boms || []), ...(data?.boms || [])];
  const openBom = (bom) => Number(bom.docstatus) === 0
    ? navigate(`${manufacturing}?step=bom&bom=${encodeURIComponent(bom.name)}`)
    : navigate(`/projects/BOM/${encodeURIComponent(bom.name)}`);
  const createBom = () => navigate(`/projects/view/${encodeURIComponent(project)}/bom/create`);
  return <DashboardShell>
    {error && <div role="alert" className="rounded border border-destructive p-4 text-destructive">{error}</div>}
    {!data && !error && <p>{t("common.loading")}</p>}
    {data && <>
      <section className="border border-border/70 bg-card p-4">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[
          [t("projects.activity"), t(data.project.is_active === "Yes" ? "projects.active" : "projects.inactive")],
          [t("common.status"), data.project.status], [t("projects.completion"), `${Number(data.project.percent_complete || 0).toFixed(0)}%`],
          [t("projects.due"), data.project.expected_end_date || "—"],
        ].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 text-sm font-medium">{value}</dd></div>)}</dl>
      </section>
      <ModuleGrid cols={2} items={[
        { key: "bom", icon: Layers, titleKey: "manufacturing.createBom", descriptionKey: "projects.bomHelp" },
        { key: "planning", icon: CalendarRange, titleKey: "projects.startPlanning", descriptionKey: "projects.planningHelp" },
      ]} onClick={(tile) => tile.key === "bom" ? createBom() : navigate(manufacturing)} />
      {data.plans.some((plan) => Number(plan.docstatus) === 0) && <section className="overflow-hidden border border-border/70 bg-card">
        <h3 className="border-b border-border/60 px-4 py-3 text-sm font-semibold">{t("manufacturing.draftPlans")}</h3>
        <DataTable data={data.plans.filter((plan) => Number(plan.docstatus) === 0)} rowKey={(plan) => plan.name}
          onRowClick={(plan) => navigate(`${manufacturing}?step=plans&plan=${encodeURIComponent(plan.name)}`)}
          columns={[
            { id: "name", header: t("common.name"), cell: (plan) => <span className="font-medium">{plan.name}</span> },
            { id: "date", header: t("common.date"), cell: (plan) => plan.posting_date || "—" },
            { id: "qty", header: t("manufacturing.qty"), cell: (plan) => plan.total_planned_qty ?? "—" },
            { id: "status", header: t("common.status"), cell: () => <StatusBadge tone="open">{t("common.draft")}</StatusBadge> },
            { id: "actions", header: t("common.actions"), cell: (plan) => <Button type="button" size="sm" variant="outline" onClick={(event) => { event.stopPropagation(); navigate(`${manufacturing}?step=plans&plan=${encodeURIComponent(plan.name)}`); }}>{t("manufacturing.resumePlan")}</Button> },
          ]} />
        <p className="px-4 py-2 text-xs text-muted-foreground">{t("manufacturing.resumePlanHelp")}</p>
      </section>}
      {data.plans.some((plan) => Number(plan.docstatus) === 1) && <section className="overflow-hidden border border-border/70 bg-card">
        <h3 className="border-b border-border/60 px-4 py-3 text-sm font-semibold">{t("manufacturing.submittedPlans")}</h3>
        <DataTable data={data.plans.filter((plan) => Number(plan.docstatus) === 1)} rowKey={(plan) => plan.name}
          onRowClick={(plan) => navigate(`${manufacturing}?step=orders&plan=${encodeURIComponent(plan.name)}`)}
          columns={[
            { id: "name", header: t("common.name"), cell: (plan) => <span className="font-medium">{plan.name}</span> },
            { id: "date", header: t("common.date"), cell: (plan) => plan.posting_date || "—" },
            { id: "status", header: t("common.status"), cell: (plan) => plan.status || t("production.statusSubmitted") },
            { id: "actions", header: t("common.actions"), cell: (plan) => <Button type="button" size="sm" variant="outline" onClick={(event) => { event.stopPropagation(); navigate(`${manufacturing}?step=orders&plan=${encodeURIComponent(plan.name)}`); }}>{t("manufacturing.continueOrders")}</Button> },
          ]} />
      </section>}
      <section className="overflow-hidden border border-border/70 bg-card">
        <h3 className="border-b border-border/60 px-4 py-3 text-sm font-semibold">{t("production.workOrders")}</h3>
        {!visibleWorkOrders.length ? <p className="p-4 text-sm text-muted-foreground">{t("manufacturing.noOrders")}</p> : <DataTable data={visibleWorkOrders} rowKey={(order) => order.name} onRowClick={setSelectedOrder} columns={[
          { id: "name", header: t("common.name"), cell: (order) => <span className="font-medium">{order.name}</span> },
          { id: "item", header: t("manufacturing.item"), cell: (order) => order.production_item || "—" },
          { id: "status", header: t("common.status"), cell: (order) => <StatusBadge tone={statusTone(order.status)}>{order.status || "—"}</StatusBadge> },
          { id: "progress", header: t("projects.completion"), cell: (order) => t("production.woQty", { produced: order.produced_qty ?? 0, total: order.qty ?? 0 }) },
          { id: "jobs", header: t("production.jobProgress"), cell: (order) => { const cards = (data.job_cards || []).filter((card) => card.work_order === order.name); const complete = cards.filter((card) => card.status === "Completed").length; return cards.length ? <Button type="button" size="sm" variant="link" className="h-auto p-0" onClick={(event) => { event.stopPropagation(); setProgressOrder(order); }}>{t("production.jobCardsCompleted", { completed: complete, total: cards.length })}</Button> : "—"; } },
          { id: "review", header: t("common.actions"), cell: (order) => Number(order.docstatus) === 1 ? <Button type="button" size="sm" variant="outline" onClick={(event) => { event.stopPropagation(); navigate(`/projects/view/${encodeURIComponent(project)}/work-order/${encodeURIComponent(order.name)}/review`); }}>{t("production.reviewWorkOrder")}</Button> : null },
        ]} />}
      </section>
      <WorkOrderProgressDrawer order={selectedOrder} jobCards={data.job_cards} onClose={() => setSelectedOrder(null)} onProgress={() => { setProgressOrder(selectedOrder); setSelectedOrder(null); }} onReview={() => navigate(`/projects/view/${encodeURIComponent(project)}/work-order/${encodeURIComponent(selectedOrder.name)}/review`)} />
      {progressOrder && <JobCardProgressDialog order={progressOrder} onClose={() => setProgressOrder(null)} onJob={(card) => { setProgressOrder(null); setSelectedJob(card); }} />}
      {selectedJob && <JobCardPreviewModal show doc={selectedJob} onClose={() => setSelectedJob(null)} onSuccess={() => { get("method/erpnext_ui.api.get_project_manufacturing", { project }).then((response) => setData(response.message)).catch((e) => setError(e.message)); }} />}
      <section className="overflow-hidden border border-border/70 bg-card">
        <h3 className="border-b border-border/60 px-4 py-3 text-sm font-semibold">{t("projects.boms")}</h3>
        {!projectBoms.length ? <p className="p-4 text-sm text-muted-foreground">{t("projects.noBoms")}</p> : <DataTable
          data={projectBoms} rowKey={(bom) => bom.name}
          onRowClick={openBom}
          columns={[
            { id: "name", header: t("manufacturing.bom"), cell: (bom) => <span className="font-medium">{bom.name}</span> },
            { id: "item", header: t("manufacturing.item"), cell: (bom) => <span className="text-xs text-muted-foreground">{bom.item_name || bom.item}</span> },
            { id: "status", header: t("common.status"), cell: (bom) => <StatusBadge tone={Number(bom.docstatus) === 1 ? "info" : "open"}>{t(Number(bom.docstatus) === 1 ? "production.statusSubmitted" : "common.draft")}</StatusBadge> },
            { id: "actions", header: t("common.actions"), cell: (bom) => Number(bom.docstatus) === 0 ? <Button type="button" size="sm" variant="outline" onClick={(event) => { event.stopPropagation(); openBom(bom); }}>{t("manufacturing.resumeBom")}</Button> : null },
          ]}
        />}
      </section>
    </>}
  </DashboardShell>;
}
