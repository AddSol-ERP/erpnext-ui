export function matchesRequestReferences(request, filters) {
  if (filters.project && !(request.projects || []).includes(filters.project)) return false;
  if (filters.work_order && ![request.work_order, request.custom_store_work_order].includes(filters.work_order)) return false;
  return true;
}
