import { useTranslation } from "react-i18next";
import { useOperationDays } from "../../projects/useOperationDays";
import DirectOperations from "../../projects/DirectOperations";
import OperationPlanningModal from "../../projects/OperationPlanningModal";
import { workOrderSteps } from "../../projects/operationSequence";
import { OperationResourceSummary } from "../../projects/PlannedResources";

export default function OperationsPreview({ order, resources, onClose }) {
  const { t } = useTranslation();
  const duration = useOperationDays(order.operations);
  const steps = workOrderSteps(order.operations, row => row.custom_operation_head);
  return <OperationPlanningModal onClose={onClose}>
    <p className="mb-2 text-sm font-medium">{order.name} · {order.production_item}</p>
    <DirectOperations rows={steps} catalog={[]} orderView={{
      movable: false,
      fields: ({ orderIndex }) => {
        const row = order.operations[orderIndex];
        const estimate = duration(row);
        return <dl className="col-span-full grid grid-cols-[minmax(0,1fr)_auto] gap-3 text-sm">
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">{t("manufacturing.workstation")}</dt>
            <dd className="break-words">{row.workstation || row.workstation_type || "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t(estimate ? "manufacturing.estimatedDays" : "manufacturing.durationMinutes")}</dt>
            <dd className="tabular-nums">{estimate?.days ?? row.time_in_mins ?? "—"}</dd>
          </div>
        </dl>;
      },
    }} renderDetails={(head, { orderIndex }) => {
      const row = order.operations[orderIndex];
      const approvals = (order.custom_approval_rules || []).filter(rule => rule.operation_row
        ? rule.operation_row === row.name : Number(rule.operation_row_index) === orderIndex + 1)
        .map(rule => rule.approval_template || rule.instruction_snapshot).filter(Boolean);
      return <div className="text-xs text-muted-foreground">
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {row.custom_preferred_start && <span>{t("manufacturing.preferredStart")}: {row.custom_preferred_start}</span>}
          {row.custom_preferred_end && <span>{t("manufacturing.targetEnd")}: {row.custom_preferred_end}</span>}
          {row.planned_start_time && <span>{t("manufacturing.plannedStart")}: {row.planned_start_time}</span>}
          {row.planned_end_time && <span>{t("manufacturing.plannedEnd")}: {row.planned_end_time}</span>}
        </div>
        {!!approvals.length && <p>{t("manufacturing.holdPoint")}: {approvals.join(" · ")}</p>}
        {head && <OperationResourceSummary resources={resources} head={head} />}
      </div>;
    }} />
  </OperationPlanningModal>;
}
