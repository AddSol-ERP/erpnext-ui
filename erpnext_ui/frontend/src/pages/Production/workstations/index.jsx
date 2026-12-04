import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { createPortal } from "react-dom";
import { Factory, Filter } from "lucide-react";
import DashboardShell from "../../../components/dashboard/DashboardShell";
import ModuleGrid from "../../../components/dashboard/ModuleGrid";
import FormSelect from "../../../components/FormSelect";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useHeader } from "../../../context/HeaderContext";
import { get } from "../../../services/api";

export default function Workstations() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { setHeader } = useHeader();
  const [stations, setStations] = useState([]);
  const [type, setType] = useState("");
  const [headerTarget, setHeaderTarget] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const requestId = useRef(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setHeaderTarget(document.getElementById("list-header-search")));
    return () => cancelAnimationFrame(frame);
  }, []);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const list = await get("resource/Workstation", { fields: JSON.stringify(["name", "workstation_name", "workstation_type"]), order_by: "name asc", limit_page_length: 0 });
      if (id === requestId.current) setStations(list.data || []);
    } catch (err) {
      if (id === requestId.current) { setStations([]); setError(err); }
    } finally { if (id === requestId.current) setLoading(false); }
  }, []);

  useEffect(() => {
    setHeader({ title: t("production.workstationsTitle"), subtitle: t("production.chooseWorkstation"), breadcrumbs: [
      { label: t("common.home"), path: "/" }, { label: t("nav.production"), path: "/production" }, { label: t("production.workstationsTitle") },
    ] });
    return () => setHeader({});
  }, [setHeader, t]);
  useEffect(() => {
    // Synchronize the current page with permission-filtered ERPNext records.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    return () => { requestId.current += 1; };
  }, [load]);

  const types = useMemo(() => [...new Set(stations.map((station) => station.workstation_type).filter(Boolean))].sort(), [stations]);
  const tiles = useMemo(() => stations.filter((station) => !type || station.workstation_type === type).map((station) => ({
    key: station.name,
    icon: Factory,
    title: station.workstation_name || station.name,
    description: [station.workstation_name && station.workstation_name !== station.name ? station.name : "", station.workstation_type].filter(Boolean).join(" · "),
    route: `/production/workstations/${encodeURIComponent(station.name)}`,
  })), [stations, type]);

  const filterControl = <Popover><PopoverTrigger asChild><Button type="button" variant="outline" size="sm" aria-label={t("common.filter")}><Filter />{t("common.filter")}{type ? " (1)" : ""}</Button></PopoverTrigger><PopoverContent align="end"><label htmlFor="workstation-type-filter" className="text-sm font-medium">{t("common.type")}</label><FormSelect id="workstation-type-filter" value={type} onChange={setType} placeholder={t("common.all")} options={types.map((value) => ({ value, label: value }))} /><Button type="button" variant="outline" size="sm" onClick={() => setType("")}>{t("common.clear")}</Button></PopoverContent></Popover>;

  return <DashboardShell>
    {headerTarget && createPortal(filterControl, headerTarget)}
    <div className="flex justify-end xl:hidden">{filterControl}</div>
    {loading && <p className="text-sm text-muted-foreground">{t("common.loading")}</p>}
    {error && <div role="alert" className="flex items-center gap-2 text-sm text-destructive">{error.message || t("production.loadFailed")} <Button size="sm" variant="outline" onClick={load}>{t("common.retry")}</Button></div>}
    {!loading && !error && !tiles.length && <p className="text-sm text-muted-foreground">{t("production.noWorkstations")}</p>}
    {!loading && !error && <ModuleGrid items={tiles} onClick={(tile) => navigate(tile.route)} />}
  </DashboardShell>;
}
