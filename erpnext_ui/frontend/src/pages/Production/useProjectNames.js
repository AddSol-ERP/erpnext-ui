import { useEffect, useState } from "react";
import { get } from "../../services/api";

// Project list permissions are applied by Frappe. Missing names fall back to
// the project ID without blocking access to the job card or work order.
export function useMasterNames(projects, doctype, field) {
  const [names, setNames] = useState({});
  const key = JSON.stringify([...new Set(projects.filter(Boolean))].sort());
  useEffect(() => {
    const ids = JSON.parse(key);
    if (!ids.length) return;
    let active = true;
    get(`resource/${encodeURIComponent(doctype)}`, { fields: JSON.stringify(["name", field]),
      filters: JSON.stringify([["name", "in", ids]]), limit_page_length: ids.length })
      .then((response) => { if (active) setNames(Object.fromEntries((response.data || []).map((row) => [row.name, row[field]]))); })
      .catch(() => { if (active) setNames({}); });
    return () => { active = false; };
  }, [key, doctype, field]);
  return names;
}

export const useProjectNames = (ids) => useMasterNames(ids, "Project", "project_name");

export function useProjectHeading(id) {
  const name = useProjectNames([id])[id];
  return name && name !== id ? `${name} (${id})` : id;
}

export function formatProject(project, name) {
  return project && name && name !== project ? `${project} · ${name}` : project || "";
}
