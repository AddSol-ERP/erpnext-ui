export function jobCardPath(name) {
  return `/production/job-cards/${encodeURIComponent(name)}`;
}

export function jobCardWorkOrderPath(workOrder, project) {
  if (!workOrder) return "/production/job-cards";
  const order = encodeURIComponent(workOrder);
  return project ? `/projects/view/${encodeURIComponent(project)}/work-order/${order}/review` : `/production/work-order/${order}/review`;
}

export function cuttingPlanPath(jobCard) {
  return `/production/Cutting%20Plan/new?job_card=${encodeURIComponent(jobCard)}`;
}
