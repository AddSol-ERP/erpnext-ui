import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ChevronDown, ChevronRight, UserRound } from "lucide-react";
import { useHeader } from "../../context/HeaderContext";
import { getMethod } from "../../services/api";
import DashboardShell from "../../components/dashboard/DashboardShell";
import { Button } from "../../components/ui/button";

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
    setHeader({ title: t("ess.organization.title"), subtitle: t("ess.organization.subtitle"), breadcrumbs: [
      { label: t("common.home"), path: "/" }, { label: t(hubTitle), path: hubPath }, { label: t("ess.organization.title") },
    ], actions: [{ label: t("common.back"), variant: "btn-outline-secondary", onClick: () => navigate(hubPath) }] });
    return () => setHeader({});
  }, [navigate, setHeader, t, hubPath, hubTitle]);
  const tree = useMemo(() => buildTree(data?.employees || []), [data]);
  const me = tree.byId.get(data?.employee);
  const search = query.trim().toLocaleLowerCase();
  const matches = useMemo(() => new Set([...tree.byId.values()].filter((p) =>
    [p.employee_name, p.designation].some((v) => v?.toLocaleLowerCase().includes(search)),
  ).map((p) => p.name)), [tree, search]);
  const visible = useMemo(() => {
    if (!search) return null;
    const ids = new Set(matches);
    for (const id of matches) {
      let person = tree.byId.get(id);
      const seen = new Set();
      while (person?.reports_to && tree.byId.has(person.reports_to) && !seen.has(person.reports_to)) {
        seen.add(person.reports_to); ids.add(person.reports_to); person = tree.byId.get(person.reports_to);
      }
    }
    return ids;
  }, [matches, search, tree]);
  const toggle = (id) => setExpanded((old) => { const next = new Set(old); next.has(id) ? next.delete(id) : next.add(id); return next; });
  const showMe = () => { setQuery(""); setMode("team"); setExpanded(new Set(me ? [me.name, me.reports_to].filter(Boolean) : [])); };
  const renderNode = (id, path = new Set()) => {
    if (path.has(id) || (visible && !visible.has(id))) return null;
    const person = tree.byId.get(id);
    if (!person) return null;
    const children = tree.children.get(id) || [];
    const open = search || expanded.has(id);
    const nextPath = new Set(path).add(id);
    return <li key={id} className="mt-3">
      <div className={`flex max-w-xl items-center gap-3 rounded-lg border bg-card p-3 ${id === me?.name ? "border-primary ring-1 ring-primary" : "border-border"}`}>
        {children.length > 0 ? <button type="button" className="rounded p-1 hover:bg-muted" onClick={() => toggle(id)} aria-expanded={!!open} aria-label={`${t("ess.organization.reports")}: ${person.employee_name}`}>
          {open ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
        </button> : <span className="w-7" />}
        <UserRound className="shrink-0 text-muted-foreground" size={20} aria-hidden="true" />
        <div className="min-w-0"><div className="font-medium break-words">{person.employee_name} {id === me?.name && <span className="text-primary">({t("ess.organization.you")})</span>}</div>
          <div className="text-sm text-muted-foreground break-words">{person.designation}</div></div>
      </div>
      {!!open && children.length > 0 && <ul className="ms-4 border-s ps-3 sm:ms-7 sm:ps-5">{children.map((child) => renderNode(child, nextPath))}</ul>}
    </li>;
  };
  const teamRoot = me && tree.byId.has(me.reports_to) ? me.reports_to : me?.name;
  const roots = mode === "full" || search ? tree.roots : [teamRoot].filter(Boolean);
  return <DashboardShell>
    {loading ? <p role="status">{t("common.loading")}</p> : error ? <div role="alert"><p>{t("ess.organization.error")}</p><Button onClick={load}>{t("ess.organization.retry")}</Button></div> : !data?.available ? <p>{t("ess.organization.noEmployee")}</p> : <>
      <div className="flex flex-wrap items-center gap-2">
        {me && <Button variant={mode === "team" ? "default" : "outline"} onClick={showMe}>{t("ess.organization.myTeam")}</Button>}
        <Button variant={mode === "full" ? "default" : "outline"} onClick={() => { setMode("full"); setQuery(""); setExpanded(new Set()); }}>{t("ess.organization.full")}</Button>
        {me && <Button variant="outline" onClick={showMe}>{t("ess.organization.findMe")}</Button>}
        <input className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm sm:ms-auto sm:w-64" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("ess.organization.search")} aria-label={t("ess.organization.search")} />
      </div>
      {mode === "team" && me && !me.reports_to && <p className="text-sm text-muted-foreground">{t("ess.organization.noManager")}</p>}
      {(search && !matches.size) || !tree.byId.size ? <p>{t("ess.organization.noResults")}</p> : <ul>{roots.map((id) => renderNode(id))}</ul>}
    </>}
  </DashboardShell>;
}
