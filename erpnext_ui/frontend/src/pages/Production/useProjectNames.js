import { useEffect, useState } from "react";
import { get } from "../../services/api";

// Project list permissions are applied by Frappe. Missing names fall back to
// the project ID without blocking access to the job card or work order.
export function useProjectNames(projects) {
  const [names, setNames] = useState({});
  const key = JSON.stringify([...new Set(projects.filter(Boolean))].sort());
  useEffect(() => {
    const ids = JSON.parse(key);
    if (!ids.length) return;
    let active = true;
    get("resource/Project", { fields: JSON.stringify(["name", "project_name"]),
      filters: JSON.stringify([["name", "in", ids]]), limit_page_length: ids.length })
      .then((response) => { if (active) setNames(Object.fromEntries((response.data || []).map((row) => [row.name, row.project_name]))); })
      .catch(() => { if (active) setNames({}); });
    return () => { active = false; };
  }, [key]);
  return names;
}

export function formatProject(project, name) {
  return project && name && name !== project ? `${project} · ${name}` : project || "";
}
