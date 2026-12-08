export const projectDocumentKinds = {
  plans: { label: "manufacturing.plans", doctype: "Production Plan" },
  orders: { label: "production.workOrders", doctype: "Work Order" },
  boms: { label: "projects.boms", doctype: "BOM" },
  requests: { label: "projects.projectRequests", doctype: "Material Request" },
  purchase_orders: { label: "projects.projectPurchaseOrders", doctype: "Purchase Order" },
  receipts: { label: "projects.projectReceipts", doctype: "Purchase Receipt" },
  stock: { label: "projects.projectStock", doctype: "Stock Entry" },
};

export function projectDocumentPath(project, kind, row) {
  const name = encodeURIComponent(row.name);
  const root = `/projects/view/${encodeURIComponent(project)}`;
  if (kind === "plans") return `${root}/manufacturing?step=${Number(row.docstatus) === 0 ? "plans" : "orders"}&plan=${name}`;
  if (kind === "orders") return `${root}/work-order/${name}/review`;
  if (kind === "boms") return Number(row.docstatus) === 0 ? `${root}/manufacturing?step=bom&bom=${name}` : `/projects/BOM/${name}`;
  if (kind === "requests") return `/store/material-request/${name}`;
  if (kind === "purchase_orders") return `/purchase/Purchase%20Order/${name}`;
  if (kind === "receipts") return `/store/purchase-receipt/${name}`;
  return `/store/Stock%20Entry/${name}`;
}
