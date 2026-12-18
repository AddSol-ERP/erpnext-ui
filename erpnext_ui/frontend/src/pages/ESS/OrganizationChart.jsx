import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ChevronRight, UserRound, UsersRound } from "lucide-react";
import { useHeader } from "../../context/HeaderContext";
import { getMethod } from "../../services/api";
import DashboardShell from "../../components/dashboard/DashboardShell";
import { Button } from "../../components/ui/button";
import { Card, CardContent } from "../../components/ui/card";
import "./organizationChart.css";

function buildTree(employees) {
  const byId = new Map(employees.map((person) => [person.name, person]));
  const children = new Map();
  const roots = [];
  for (const person of employees) {
    let parent = person.reports_to;
    const seen = new Set([person.name]);
    let cursor = parent;
    while (cursor && byId.has(cursor)) {
      if (seen.has(cursor)) { parent = null; break; }
      seen.add(cursor);
      cursor = byId.get(cursor).reports_to;
    }
    if (!parent || !byId.has(parent)) roots.push(person.name);
    else children.set(parent, [...(children.get(parent) || []), person.name]);
  }
  return { byId, children, roots };
}

function ReportConnections({ children, count }) {
  const container = useRef(null);
  const [paths, setPaths] = useState([]);
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const update = () => {
      const bounds = element.getBoundingClientRect();
      const cards = [...element.querySelectorAll(".org-report-card")];
      const rows = new Map();
      for (const card of cards) {
        const box = card.getBoundingClientRect();
        const top = Math.round(box.top - bounds.top);
        const positions = rows.get(top) || [];
        positions.push(box.left - bounds.left + box.width / 2);
        rows.set(top, positions);
      }
      const next = [];
      const spine = 8;
      const center = bounds.width / 2;
      next.push(`M ${center} 0 V 10 H ${spine}`);
      for (const [top, positions] of rows) {
        const branchY = top - 8;
        next.push(`M ${spine} 10 V ${branchY} H ${Math.max(...positions)}`);
        for (const x of positions) next.push(`M ${x} ${branchY} V ${top}`);
      }
      setPaths(next);
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    for (const card of element.querySelectorAll(".org-report-card")) observer.observe(card);
    update();
    return () => observer.disconnect();
  }, [count]);
  return <div className="org-connected-reports" ref={container}>
    <svg className="org-report-lines" aria-hidden="true">{paths.map((path, index) => <path key={index} d={path} />)}</svg>
    <div className="org-grid org-report-grid">{children}</div>
  </div>;
}

export default function OrganizationChart({ context = "ess" }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setHeader } = useHeader();
  const hubPath = context === "hr" ? "/hr" : "/ess";
  const hubTitle = context === "hr" ? "hr.header.title" : "ess.header.title";
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const load = useCallback(async () => {
    setLoading(true); setError(false);
    try {
      const result = await getMethod("method/erpnext_ui.api.get_organization_chart");
      setData(result);
      setSelected(result.employee || null);
    } catch { setError(true); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { Promise.resolve().then(load); }, [load]);
  useEffect(() => {
    setHeader({ title: t("ess.organization.title"), subtitle: t("ess.organization.subtitle"), breadcrumbs: [
      { label: t("common.home"), path: "/" }, { label: t(hubTitle), path: hubPath }, { label: t("ess.organization.title") },
    ], actions: [{ label: t("common.back"), variant: "btn-outline-secondary", onClick: () => navigate(hubPath) }] });
    return () => setHeader({});
  }, [navigate, setHeader, t, hubPath, hubTitle]);
  const tree = useMemo(() => buildTree(data?.employees || []), [data]);
  const me = tree.byId.get(data?.employee);
  const person = tree.byId.get(selected);
  const search = query.trim().toLocaleLowerCase();
  const departments = useMemo(() => [...new Set([...tree.byId.values()].map((p) => p.department).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [tree]);
  const filtering = !!search || !!department;
  const matches = useMemo(() => [...tree.byId.values()].filter((p) =>
    (!department || (department === "__unassigned__" ? !p.department : p.department === department)) &&
    (!search || [p.employee_name, p.designation].some((v) => v?.toLocaleLowerCase().includes(search))),
  ), [tree, search, department]);
  const ancestors = [];
  const visited = new Set(person ? [person.name] : []);
  let manager = person?.reports_to;
  while (manager && tree.byId.has(manager) && !visited.has(manager)) {
    visited.add(manager);
    const next = tree.byId.get(manager);
    ancestors.unshift(next);
    manager = next.reports_to;
  }
  const reports = person ? (tree.children.get(person.name) || []).map((id) => tree.byId.get(id)) : [];
  const selectPerson = (id) => { setSelected(id); setQuery(""); setDepartment(""); };
  const renderPerson = (item, featured = false) => {
    const count = (tree.children.get(item.name) || []).length;
    return <button type="button" key={item.name} onClick={() => selectPerson(item.name)} aria-current={featured ? "true" : undefined} className={`org-person ${featured ? "org-person-featured" : ""} ${item.name === me?.name ? "org-person-current" : ""}`}>
      <span className="org-avatar"><UserRound size={20} aria-hidden="true" /></span>
      <span className="min-w-0 flex-1"><span className="block font-medium break-words">{item.employee_name || item.name} {item.name === me?.name && <span className="text-primary">({t("ess.organization.you")})</span>}</span><span className="block text-sm text-muted-foreground break-words">{item.designation}</span></span>
      {!featured && count > 0 && <span className="org-count"><UsersRound size={15} aria-hidden="true" />{count}</span>}
      {!featured && <ChevronRight size={16} className="shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden="true" />}
    </button>;
  };
  return <DashboardShell>
    {loading ? <p role="status">{t("common.loading")}</p> : error ? <div role="alert"><p>{t("ess.organization.error")}</p><Button onClick={load}>{t("ess.organization.retry")}</Button></div> : !data?.available ? <p>{t("ess.organization.noEmployee")}</p> : <Card><CardContent className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {me && <Button variant="outline" onClick={() => selectPerson(me.name)}>{t("ess.organization.findMe")}</Button>}
        <Button variant="outline" onClick={() => { setSelected(null); setQuery(""); setDepartment(""); }}>{t("ess.organization.full")}</Button>
        <select className="h-9 max-w-full rounded-md border border-input bg-background px-3 text-sm" value={department} onChange={(e) => setDepartment(e.target.value)} aria-label={t("ess.organization.allDepartments")}>
          <option value="">{t("ess.organization.allDepartments")}</option>
          {departments.map((name) => <option key={name} value={name}>{name}</option>)}
          {[...tree.byId.values()].some((p) => !p.department) && <option value="__unassigned__">{t("ess.organization.unassigned")}</option>}
        </select>
        <input className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm sm:ms-auto sm:w-64" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("ess.organization.search")} aria-label={t("ess.organization.search")} />
      </div>
      {filtering ? <section><h2 className="mb-3 font-medium">{t("ess.organization.searchResults")}</h2>{matches.length ? <div className="org-grid">{matches.map((item) => renderPerson(item))}</div> : <p className="text-sm text-muted-foreground">{t("ess.organization.noResults")}</p>}</section> : person ? <>
        {ancestors.length > 0 && <nav aria-label={t("ess.organization.reportingLine")} className="org-ancestors">{ancestors.map((item) => <div key={item.name} className="org-ancestor">{renderPerson(item)}</div>)}</nav>}
        <div className="org-focus">{renderPerson(person, true)}</div>
        <section className="org-reports"><h2 className="mb-3 flex items-center gap-2 font-medium">{t("ess.organization.reports")} <span className="text-sm text-muted-foreground">({reports.length})</span></h2>{reports.length ? <ReportConnections count={reports.length}>{reports.map((item) => <div key={item.name} className="org-report-card">{renderPerson(item)}</div>)}</ReportConnections> : <p className="text-sm text-muted-foreground">{t("ess.organization.noReports")}</p>}</section>
      </> : <section><h2 className="mb-3 font-medium">{t("ess.organization.topLevel")}</h2>{tree.roots.length ? <div className="org-grid">{tree.roots.map((id) => renderPerson(tree.byId.get(id)))}</div> : <p className="text-sm text-muted-foreground">{t("ess.organization.noResults")}</p>}</section>}
    </CardContent></Card>}
  </DashboardShell>;
}
