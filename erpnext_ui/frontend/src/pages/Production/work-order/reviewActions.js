import { workOrderActionsFor } from "../actions.js";

// A stock transfer can put a work order In Process before any job starts.
export function reviewWorkOrderActions(order, cards, cardsLoaded, cardsError) {
  if (!order || Number(order.docstatus) !== 1 || !cardsLoaded || cardsError) return [];
  const actions = workOrderActionsFor(order.status);
  if (!cards.length) {
    return order.operations?.length && actions.includes("startNext") ? ["release"] : actions.filter((action) => action === "reopen");
  }
  const started = cards.some((card) => ["Work In Progress", "On Hold", "Completed"].includes(card.status) || Number(card.total_completed_qty) > 0);
  if (!started && actions.includes("startNext")) return ["startNext"];
  return actions;
}
