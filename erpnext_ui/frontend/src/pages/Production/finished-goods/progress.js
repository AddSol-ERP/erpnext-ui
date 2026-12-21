/**
 * Project a single finished-good requirement onto the board.
 * All quantities passed here must already be in the requirement's stock UOM.
 * Only include work orders that the caller can read, and only call totals
 * complete when the caller has established that the order set is complete.
 */
export function finishedGoodsProgress({ requiredQty, workOrders = [], jobCards = [], ordersComplete = false }) {
  const required = Number(requiredQty);
  const validRequirement = Number.isFinite(required) && required > 0;
  const activeOrders = workOrders.filter((order) => Number(order.docstatus) !== 2);
  const orderNames = new Set(activeOrders.map((order) => order.name));
  const jobs = jobCards.filter((job) => Number(job.docstatus) !== 2 && orderNames.has(job.work_order));
  const produced = activeOrders.reduce((sum, order) => {
    const quantity = Number(order.produced_qty);
    return sum + (Number.isFinite(quantity) ? Math.max(0, quantity) : 0);
  }, 0);
  const started = produced > 0 || activeOrders.some((order) => order.status === "In Process") || jobs.some(
    (job) => ["Work In Progress", "On Hold", "Completed"].includes(job.status) || Number(job.total_completed_qty) > 0,
  );
  // Visible production alone can prove completion, even when other orders may
  // be hidden. It cannot establish the exact remaining quantity.
  const complete = validRequirement && produced >= required;

  return {
    stage: complete ? "completed" : started ? "inProgress" : "pending",
    required: validRequirement ? required : null,
    // This is a lower bound when some work orders are not visible.
    produced,
    remaining: ordersComplete && validRequirement ? Math.max(0, required - produced) : null,
    overproduced: ordersComplete && validRequirement ? Math.max(0, produced - required) : null,
    ordersComplete,
    // Per-operation quantities may refer to the same units and must not be summed.
    operations: jobs.map((job) => ({
      name: job.name,
      workOrder: job.work_order,
      operation: job.operation,
      workstation: job.workstation,
      status: job.status,
      completedQty: job.total_completed_qty != null && Number.isFinite(Number(job.total_completed_qty)) ? Math.max(0, Number(job.total_completed_qty)) : null,
      forQty: job.for_quantity != null && Number.isFinite(Number(job.for_quantity)) ? Math.max(0, Number(job.for_quantity)) : null,
    })),
  };
}

export function makeFinishedGoodsCards({ requirements = [], work_orders = [], job_cards = [], plans = [], plans_available = true }) {
  const groups = requirements.map((requirement) => ({ ...requirement, workOrders: [], plans: [] }));
  const byLine = new Map(groups.map((group) => [group.id, group]));
  for (const plan of plans.filter((entry) => Number(entry.docstatus) !== 2)) {
    for (const line of plan.items || []) {
      const group = byLine.get(line.sales_order_item);
      if (group && group.sales_order === line.sales_order && group.item === line.item && !group.plans.includes(plan)) group.plans.push(plan);
    }
  }
  for (const order of work_orders) {
    const group = byLine.get(order.sales_order_item);
    // Do not combine unrelated items or incompatible units under a sales line.
    if (group && group.sales_order === order.sales_order && group.item === order.item && group.uom && group.uom === order.uom) {
      group.workOrders.push(order);
    } else {
      groups.push({ id: `work-order:${order.name}`, item: order.item, project: order.project, sales_order: order.sales_order,
        required_qty: order.qty, uom: order.uom, due_date: order.due_date, modified: order.modified, plans: [], workOrders: [order] });
    }
  }
  return groups.map((group) => {
    const progress = finishedGoodsProgress({ requiredQty: group.required_qty, workOrders: group.workOrders, jobCards: job_cards,
      ordersComplete: group.id.startsWith("work-order:") });
    const orderNames = new Set(group.workOrders.map((order) => order.name));
    const jobs = job_cards.filter((job) => orderNames.has(job.work_order) && Number(job.docstatus) !== 2);
    const planningStage = group.workOrders.length || group.plans.some((plan) => Number(plan.docstatus) === 1) ? "ready"
      : group.plans.length ? "draft" : plans_available ? "unplanned" : "unknownPlanning";
    const timestamps = progress.stage === "pending" ? [group.modified, ...group.plans.map((plan) => plan.modified), ...group.workOrders.map((order) => order.modified)]
      : [...group.workOrders.map((order) => order.modified), ...jobs.map((job) => job.modified)];
    return { ...group, progress, planningStage, recent: timestamps.filter(Boolean).sort().at(-1) || "" };
  }).sort((a, b) => b.recent.localeCompare(a.recent) || String(a.id).localeCompare(String(b.id)));
}
