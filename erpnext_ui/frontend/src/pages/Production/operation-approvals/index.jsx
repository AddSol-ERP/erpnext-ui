import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { useHeader } from "../../../context/HeaderContext";
import { useRole } from "../../../context/RoleContext";
import { get } from "../../../services/api";
import ActionBar from "../../../components/ActionBar";
import RecordListLayout from "../../../components/List/RecordListLayout";
import KanbanBoard from "../../../components/List/KanbanBoard";
import DataTable from "../../../components/List/DataTable";
import { ListRow } from "../../../components/List/ListRow";
import { StatusBadge } from "../../../components/List/StatusBadge";
import Pagination from "../../../components/Pagination";
import { listFilterHandlers } from "../../../lib/filterChips";
import { Button } from "@/components/ui/button";
import JobCardPreviewModal from "../job-cards/JobCardPreviewModal";

const PAGE_SIZE = 10;

export default function OperationApprovals() {
  const { t } = useTranslation();
  const { project } = useParams();
  const { setHeader } = useHeader();
  const { userRoles } = useRole();
  const manager = userRoles?.some((role) => ["Manufacturing Manager", "System Manager"].includes(role));
  const [scope, setScope] = useState("mine");
  const [view, setView] = useState("list");
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({});
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const requestId = useRef(0);
  const doc = useMemo(() => selected ? { name: selected.job_card } : null, [selected]);
  const resetPage = useCallback(() => setPage(1), []);
  const filterUi = useMemo(() => listFilterHandlers(setFilters, resetPage), [resetPage]);
  const filterConfig = useMemo(() => ({ filters: [
    ...(!project ? [{ label: "Project", field: "project", type: "link", doctype: "Project" }] : []),
    { label: "Work order", field: "work_order", type: "link", doctype: "Work Order" },
    { label: "Operation", field: "operation", type: "link", doctype: "Operation" },
    { label: "Approval role", field: "approval_role", type: "link", doctype: "Role" },
    { label: "Stage", field: "approval_point", type: "select", options: ["Before Start", "After Work", "Before Completion"] },
    { label: "Status", field: "readiness", type: "select", options: [{ value: "ready", label: "Ready" }, { value: "waiting", label: "Waiting for work" }] },
  ] }), [project]);
  const load = useCallback(async () => {
    const request = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const response = await get("method/erpnext_ui.api.get_pending_operation_approvals", { scope, ...(project ? { project } : {}) });
      if (request === requestId.current) setRows(response.message || []);
    } catch (e) {
      if (request === requestId.current) { setRows([]); setError(e); }
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [scope, project]);
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);
  useEffect(() => {
    setHeader({ title: t("approvals.operationApprovals"), breadcrumbs: project ? [{ label: t("common.home"), path: "/" }, { label: t("projects.title"), path: "/projects" }, { label: project, path: `/projects/view/${encodeURIComponent(project)}` }, { label: t("approvals.operationApprovals") }] : [{ label: t("common.home"), path: "/" }, { label: t("nav.production"), path: "/production" }, { label: t("approvals.operationApprovals") }], actions: [{ label: t("common.refresh"), variant: "btn-outline-primary", onClick: () => loadRef.current() }] });
    return () => setHeader({});
  }, [setHeader, t, project]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    return () => { requestId.current += 1; };
  }, [load]);

  const query = search.trim().toLowerCase();
  const visible = rows.filter((row) =>
    (!project || row.project === project) &&
    Object.entries(filters).every(([key, value]) => key === "readiness" ? (value === "ready" ? row.ready : !row.ready) : row[key] === value) &&
    (!query || [row.project, row.work_order, row.job_card, row.operation, row.approval_role, row.instruction, row.perspective].some((value) => String(value || "").toLowerCase().includes(query)))
  );
  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const offset = (currentPage - 1) * PAGE_SIZE;
  const pageRows = visible.slice(offset, offset + PAGE_SIZE);
  const listData = pageRows.map((row) => ({ title: row.job_card, subtitle: [row.operation, row.instruction, row.approval_point].filter(Boolean).join(" · "), status: row.ready ? "complete" : "pending", statusColor: row.ready ? "complete" : "pending", statusLabel: row.ready ? "Ready" : "Waiting for work", raw: row }));
  const columns = [
    { id: "job_card", header: "Job card / Work order", cell: (row) => <div><div className="font-medium">{row.raw.job_card}</div><div className="text-muted-foreground">{row.raw.work_order || "—"}</div></div> },
    { id: "project", header: "Project", hideBelow: "lg", cell: (row) => row.raw.project || "—" },
    { id: "operation", header: "Operation", cell: (row) => row.raw.operation || "—" },
    { id: "instruction", header: "Approval instruction", cell: (row) => <div className="min-w-40 whitespace-normal"><div className="font-medium text-foreground">{row.raw.instruction || "—"}</div><div>{row.raw.approval_point}{row.raw.perspective && ` · ${row.raw.perspective}`}{Number(row.raw.attachment_required) === 1 && " · Attachment required"}</div></div> },
    { id: "role", header: "Role", hideBelow: "lg", cell: (row) => row.raw.approval_role },
    { id: "status", header: t("common.status"), cell: (row) => <StatusBadge tone={row.status}>{row.statusLabel}</StatusBadge> },
    { id: "action", header: "", cell: (row) => <Button type="button" size="sm" variant="outline" onClick={(event) => { event.stopPropagation(); setSelected(row.raw); }}>Review<span className="sr-only"> {row.raw.job_card}</span></Button> },
  ];

  return <>
    {selected && (!project || selected.project === project) && <JobCardPreviewModal show doc={doc} focusRule={selected.rule_name} onClose={() => setSelected(null)} onSuccess={load} />}
    <RecordListLayout
      view={view} views={["list", "kanban"]} onViewChange={setView} sortOptions={[]}
      tabs={<div className="flex items-center" role="group" aria-label="Approval scope">{[{ key: "mine", label: "My approvals" }, ...(manager ? [{ key: "all", label: "All pending" }] : [])].map((tab) => <button key={tab.key} type="button" aria-pressed={scope === tab.key} onClick={() => { setScope(tab.key); resetPage(); }} className="px-3 text-xs font-medium">{tab.label}{scope === tab.key && !loading ? ` (${project ? rows.filter((row) => row.project === project).length : rows.length})` : ""}</button>)}</div>}
      loading={loading} error={error} onRetry={load}
      actionBar={<ActionBar onSearch={(value) => { setSearch(value); resetPage(); }} resultCount={visible.length} filterConfig={filterConfig} selectedFilters={filters} {...filterUi} />}
      listCards={<div className="card-stack flex flex-col gap-2.5">{listData.map((item, index) => <ListRow key={`${item.raw.job_card}-${item.raw.rule_name}`} item={item} index={offset + index + 1} onClick={setSelected} />)}</div>}
      grid={<KanbanBoard items={listData} onItemClick={setSelected} groupByStatus={false} rowKey={(item) => `${item.raw.job_card}-${item.raw.rule_name}`} cardFields={["project", "work_order", "approval_role", "perspective"]} fieldLabels={{ project: "Project", work_order: "Work order", approval_role: "Role", perspective: "Perspective" }} />}
      table={<DataTable columns={columns} data={listData} rowKey={(row) => `${row.raw.job_card}-${row.raw.rule_name}`} onRowClick={(row) => setSelected(row.raw)} rowOffset={offset} />}
      pagination={<Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setPage} totalItems={visible.length} pageSize={PAGE_SIZE} disabled={loading} />}
      isEmpty={!loading && visible.length === 0} emptyTitle="No pending approvals" emptyDescription={search || Object.keys(filters).length ? "Try changing your search or filters." : "Pending operation approvals will appear here."}
    />
  </>;
}
