import { get } from "../../../services/api";
import { submitDocument } from "../../../lib/docTransition";

export async function canSaveAndSubmitPlan() {
  const response = await get("method/erpnext_ui.api.get_production_plan_submit_capability");
  return response.message?.allowed === true;
}

export async function submitSavedPlan(name) {
  if (!await canSaveAndSubmitPlan()) throw new Error("Submission is unavailable or requires a workflow action. Open the saved plan to continue.");
  return submitDocument({ doctype: "Production Plan", name });
}
