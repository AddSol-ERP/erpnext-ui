import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ChevronDown, ChevronRight, UserRound, Minus, Plus, Maximize2 } from "lucide-react";
import { useHeader } from "../../context/HeaderContext";
import { getMethod } from "../../services/api";
import DashboardShell from "../../components/dashboard/DashboardShell";
import { Button } from "../../components/ui/button";
import Tree from "react-d3-tree";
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

export default function OrganizationChart({ context = "ess" }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setHeader } = useHeader();
  const hubPath = context === "hr" ? "/hr" : "/ess";
  const hubTitle = context === "hr" ? "hr.header.title" : "ess.header.title";
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState("team");
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [zoom, setZoom] = useState(1);
  const viewport = useRef(null);
  const [viewportWidth, setViewportWidth] = useState(800);
  const [viewKey, setViewKey] = useState(0);
  const [expanded, setExpanded] = useState(new Set());
  const load = useCallback(async () => {
    setLoading(true); setError(false);
    try {
      const result = await getMethod("method/erpnext_ui.api.get_organization_chart");
      setData(result);
      if (result.available && !result.employee) setMode("full");
      const current = result.employees?.find((person) => person.name === result.employee);
      setExpanded(new Set([current?.name, current?.reports_to].filter(Boolean)));
    }
    catch { setError(true); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { Promise.resolve().then(load); }, [load]);
  useEffect(() => {
    if (!viewport.current) return;
    const observer = new ResizeObserver(([entry]) => setViewportWidth(entry.contentRect.width));
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, [data, loading, error]);
  useEffect(() => {
    setHeader({ title: t("ess.organization.title"), subtitle: t("ess.organization.subtitle"), breadcrumbs: [
      { label: t("common.home"), path: "/" }, { label: t(hubTitle), path: hubPath }, { label: t("ess.organization.title") },
    ], actions: [{ label: t("common.back"), variant: "btn-outline-secondary", onClick: () => navigate(hubPath) }] });
    return () => setHeader({});
  }, [navigate, setHeader, t, hubPath, hubTitle]);
  const tree = useMemo(() => buildTree(data?.employees || []), [data]);
  const me = tree.byId.get(data?.employee);
  const search = query.trim().toLocaleLowerCase();
  const departments = useMemo(() => [...new Set([...tree.byId.values()].map((p) => p.department).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [tree]);
  const filtering = !!search || !!department;
  const matches = useMemo(() => new Set([...tree.byId.values()].filter((p) =>
    (!department || (department === "__unassigned__" ? !p.department : p.department === department)) &&
    (!search || [p.employee_name, p.designation].some((v) => v?.toLocaleLowerCase().includes(search))),
  ).map((p) => p.name)), [tree, search, department]);
  const visible = useMemo(() => {
    if (!filtering) return null;
    const ids = new Set(matches);
    for (const id of matches) {
      let person = tree.byId.get(id);
      const seen = new Set();
      while (person?.reports_to && tree.byId.has(person.reports_to) && !seen.has(person.reports_to)) {
        seen.add(person.reports_to); ids.add(person.reports_to); person = tree.byId.get(person.reports_to);
      }
    }
    return ids;
  }, [matches, filtering, tree]);
  const toggle = (id) => setExpanded((old) => { const next = new Set(old); next.has(id) ? next.delete(id) : next.add(id); return next; });
  const showMe = () => { setQuery(""); setDepartment(""); setMode("team"); setExpanded(new Set(me ? [me.name, me.reports_to].filter(Boolean) : [])); };
  const renderNode = (id, path = new Set()) => {
    if (path.has(id) || (visible && !visible.has(id))) return null;
    const person = tree.byId.get(id);
    if (!person) return null;
    const children = (tree.children.get(id) || []).filter((child) => !visible || visible.has(child));
    const open = filtering || expanded.has(id);
    const nextPath = new Set(path).add(id);
    return <li key={id}>
      <div className={`org-node ${id === me?.name ? "org-node-current" : ""}`}>
        <UserRound className="shrink-0 text-muted-foreground" size={20} aria-hidden="true" />
        <div className="min-w-0"><div className="font-medium break-words">{person.employee_name} {id === me?.name && <span className="text-primary">({t("ess.organization.you")})</span>}</div>
          <div className="text-sm text-muted-foreground break-words">{person.designation}</div></div>
        {children.length > 0 && <button type="button" className="org-expand" onClick={() => toggle(id)} disabled={filtering} aria-expanded={!!open} aria-label={`${t("ess.organization.reports")}: ${person.employee_name}`}>
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}<span>{children.length}</span>
        </button>}
      </div>
      {!!open && children.length > 0 && <ul>{children.map((child) => renderNode(child, nextPath))}</ul>}
    </li>;
  };
  const teamRoot = me && tree.byId.has(me.reports_to) ? me.reports_to : me?.name;
  const roots = mode === "full" || filtering ? tree.roots : [teamRoot].filter(Boolean);
  const makeDatum = (id, path = new Set()) => {
    if (path.has(id) || (visible && !visible.has(id))) return null;
    const person = tree.byId.get(id);
    if (!person) return null;
    const nextPath = new Set(path).add(id);
    const childIds = (tree.children.get(id) || []).filter((child) => !visible || visible.has(child));
    return { name: person.employee_name || person.name, attributes: { id, designation: person.designation || "", count: childIds.length },
      children: (filtering || expanded.has(id)) ? childIds.map((child) => makeDatum(child, nextPath)).filter(Boolean) : [] };
  };
  const chartData = { name: "root", attributes: { root: true }, children: roots.map((id) => makeDatum(id)).filter(Boolean) };
  const fit = () => {
    const dimensions = (node) => {
      if (!node.children?.length) return { leaves: 1, depth: 1 };
      const sizes = node.children.map(dimensions);
      return { leaves: sizes.reduce((sum, size) => sum + size.leaves, 0), depth: 1 + Math.max(...sizes.map((size) => size.depth)) };
    };
    const size = dimensions(chartData);
    setZoom(Math.max(0.3, Math.min(1, (viewportWidth - 48) / (size.leaves * 260), 480 / (size.depth * 145))));
    setViewKey((value) => value + 1);
  };
  const renderTreeNode = ({ nodeDatum }) => {
    if (nodeDatum.attributes?.root) return <g />;
    const { id, designation, count } = nodeDatum.attributes;
    const open = filtering || expanded.has(id);
    return <foreignObject x={-112} y={-38} width={224} height={88}>
      <div xmlns="http://www.w3.org/1999/xhtml" className={`org-node ${id === me?.name ? "org-node-current" : ""}`}>
        <UserRound className="shrink-0 text-muted-foreground" size={20} aria-hidden="true" />
        <div className="min-w-0"><div className="org-node-text font-medium break-words" title={nodeDatum.name}>{nodeDatum.name} {id === me?.name && <span className="text-primary">({t("ess.organization.you")})</span>}</div><div className="org-node-text text-sm text-muted-foreground break-words" title={designation}>{designation}</div></div>
        {count > 0 && <button type="button" className="org-expand" onClick={() => toggle(id)} disabled={filtering} aria-expanded={!!open} aria-label={`${t("ess.organization.reports")}: ${nodeDatum.name}`}>{open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}<span>{count}</span></button>}
      </div>
    </foreignObject>;
  };
  return <DashboardShell>
    {loading ? <p role="status">{t("common.loading")}</p> : error ? <div role="alert"><p>{t("ess.organization.error")}</p><Button onClick={load}>{t("ess.organization.retry")}</Button></div> : !data?.available ? <p>{t("ess.organization.noEmployee")}</p> : <Card><CardContent className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {me && <Button variant={mode === "team" ? "default" : "outline"} onClick={showMe}>{t("ess.organization.myTeam")}</Button>}
        <Button variant={mode === "full" ? "default" : "outline"} onClick={() => { setMode("full"); setQuery(""); setDepartment(""); setExpanded(new Set()); }}>{t("ess.organization.full")}</Button>
        {me && <Button variant="outline" onClick={showMe}>{t("ess.organization.findMe")}</Button>}
        <select className="h-9 max-w-full rounded-md border border-input bg-background px-3 text-sm" value={department} onChange={(e) => setDepartment(e.target.value)} aria-label={t("ess.organization.allDepartments")}>
          <option value="">{t("ess.organization.allDepartments")}</option>
          {departments.map((name) => <option key={name} value={name}>{name}</option>)}
          {[...tree.byId.values()].some((p) => !p.department) && <option value="__unassigned__">{t("ess.organization.unassigned")}</option>}
        </select>
        <input className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm sm:ms-auto sm:w-64" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("ess.organization.search")} aria-label={t("ess.organization.search")} />
      </div>
      {mode === "team" && me && !me.reports_to && <p className="text-sm text-muted-foreground">{t("ess.organization.noManager")}</p>}
      {(filtering && !matches.size) || !tree.byId.size ? <p>{t("ess.organization.noResults")}</p> : <>
        <div className="org-viewport hidden md:block" ref={viewport} aria-label={t("ess.organization.tileTitle")}>
          <Tree key={viewKey} data={chartData} orientation="vertical" pathFunc="step" nodeSize={{ x: 260, y: 145 }} translate={{ x: viewportWidth / 2, y: -60 }} zoom={zoom} scaleExtent={{ min: 0.3, max: 1.5 }} collapsible={false} renderCustomNodeElement={renderTreeNode} pathClassFunc={({ source }) => source.data.attributes?.root ? "org-root-link" : "org-link"} />
        </div>
        <div className="md:hidden"><ul className="org-tree">{roots.map((id) => renderNode(id))}</ul></div>
        <div className="hidden justify-end gap-2 md:flex">
          <Button variant="outline" size="icon" onClick={() => setZoom((value) => Math.max(0.4, value - 0.1))} aria-label={t("ess.organization.zoomOut")}><Minus size={16} /></Button>
          <Button variant="outline" size="icon" onClick={() => setZoom((value) => Math.min(1.5, value + 0.1))} aria-label={t("ess.organization.zoomIn")}><Plus size={16} /></Button>
          <Button variant="outline" onClick={fit}><Maximize2 size={16} /> {t("ess.organization.fit")}</Button>
        </div>
      </>}
    </CardContent></Card>}
  </DashboardShell>;
}
