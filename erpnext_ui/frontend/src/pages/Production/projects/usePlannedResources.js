import { useEffect, useState } from "react";
import { get } from "../../../services/api";

// Never infer a plan from the sales line: show only the explicitly linked plan.
export default function usePlannedResources(order) {
  const name = order?.custom_operation_schedule_plan || "";
  const salesOrder = order?.sales_order || "";
  const salesLine = order?.sales_order_item || "";
  const key = JSON.stringify([name, salesOrder, salesLine]);
  const [state, setState] = useState({ key: "", resources: [], error: "" });
  useEffect(() => {
    if (!name || !salesOrder || !salesLine) return undefined;
    let active = true;
    get("method/erpnext_ui.operation_planning.get_sales_line_schedules", { sales_order: salesOrder, sales_order_item: salesLine })
      .then((response) => {
        if (!active) return;
        const plan = (response.message || []).find((item) => item.name === name);
        setState({ key, resources: plan?.resources || [], error: plan ? "" : "unavailable" });
      })
      .catch(() => { if (active) setState({ key, resources: [], error: "unavailable" }); });
    return () => { active = false; };
  }, [name, salesOrder, salesLine, key]);
  if (!name) return { resources: [], loading: false, error: "" };
  if (!salesOrder || !salesLine) return { resources: [], loading: false, error: "unavailable" };
  return state.key === key ? { ...state, loading: false } : { resources: [], loading: true, error: "" };
}
