export function resourceText(row) {
  const capacity = Number(row.planned_capacity) > 0 ? `${row.planned_capacity}${row.capacity_unit ? ` ${row.capacity_unit}` : ""}` : "";
  return [row.resource_type, row.resource_name || row.resource, capacity].filter(Boolean).join(" · ");
}

export function resourcesForOperation(resources, head) {
  return (resources || []).filter((row) => row.operation_head && row.operation_head === head);
}

export function planLevelResources(resources) {
  return (resources || []).filter((row) => row.scope === "plan" || (!row.scope && !row.operation_head));
}
