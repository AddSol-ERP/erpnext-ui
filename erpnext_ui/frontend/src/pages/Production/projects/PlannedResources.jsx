import { useTranslation } from "react-i18next";
import { planLevelResources, resourceText, resourcesForOperation } from "./plannedResourceData";

export function OperationResourceSummary({ resources, head }) {
  const { t } = useTranslation();
  const rows = resourcesForOperation(resources, head);
  if (!rows.length) return null;
  return <p className="mt-1 break-words text-xs text-muted-foreground [overflow-wrap:anywhere]"><span className="font-medium">{t("operationPlanning.resources", { defaultValue: "Planned resources" })}:</span> {rows.map(resourceText).join("; ")}</p>;
}

export default function PlannedResources({ resources = [] }) {
  const { t } = useTranslation();
  const planRows = planLevelResources(resources);
  const operationRows = resources.filter((row) => row.scope === "operation" || (!row.scope && row.operation_head));
  if (!resources.length) return null;
  return <section className="space-y-2 text-sm">
    <p className="text-xs text-muted-foreground">{t("operationPlanning.resourcesReferenceHelp", { defaultValue: "From the operation plan, for reference only." })}</p>
    {!!planRows.length && <div><h4 className="text-xs font-semibold">{t("operationPlanning.planResources")}</h4><ul className="divide-y divide-border/50">{planRows.map((row, index) => <li key={index} className="break-words py-1 text-xs [overflow-wrap:anywhere]">{resourceText(row) || "—"}</li>)}</ul></div>}
    {!!operationRows.length && <div><h4 className="text-xs font-semibold">{t("operationPlanning.operationResources")}</h4><ul className="divide-y divide-border/50">{operationRows.map((row, index) => <li key={index} className="flex min-w-0 flex-wrap gap-x-2 py-1 text-xs"><span className="font-medium">{row.operation_head || "—"}</span><span className="min-w-0 break-words text-muted-foreground [overflow-wrap:anywhere]">{resourceText(row) || "—"}</span></li>)}</ul></div>}
  </section>;
}
