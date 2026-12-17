import { workOrderActionsFor } from "../actions.js";

export function reviewWorkOrderActions(order, cards, cardsLoaded, cardsError) {
  if (!order || Number(order.docstatus) !== 1 || !cardsLoaded || cardsError) return [];
  const actions = workOrderActionsFor(order.status);
  if (!cards.length) {
    return order.operations?.length && actions.includes("startNext") ? ["release"] : actions.filter((action) => action === "reopen");
  }
  const started = cards.some((card) => ["Work In Progress", "On Hold", "Completed"].includes(card.status) || Number(card.total_completed_qty) > 0);
  if (started || order.status === "In Process") return actions.filter((action) => action !== "startNext");
  return actions.includes("startNext") ? ["startNext"] : actions;
}
