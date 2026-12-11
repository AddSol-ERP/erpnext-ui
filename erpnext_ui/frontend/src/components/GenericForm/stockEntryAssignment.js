// An explicit header project applies to every item; clearing the header clears it too.
export function applyStockEntryProject(items, project) {
  return items.map((row) => ({ ...row, project: project || "" }));
}
