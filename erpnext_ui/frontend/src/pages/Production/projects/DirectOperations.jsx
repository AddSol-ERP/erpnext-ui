import { Fragment } from "react";
import { GripVertical } from "lucide-react";
import { useTranslation } from "react-i18next";
import LinkField from "../../../components/LinkField";
import FormSelect from "../../../components/FormSelect";
import { FormField } from "../../../components/FormField";
import { Input } from "@/components/ui/input";
import { moveOperation } from "./operationSequence";

export default function DirectOperations({ rows, error, onChange }) {
  const { t } = useTranslation();
  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (!rows.length) return <p role="status">{t("common.loading")}</p>;
  const groups = [...new Set(rows.map(row => row.sequence_id))];
  const insert = n => n > groups.length
    ? t("manufacturing.newLast", { defaultValue: "New last step" })
    : t("manufacturing.insertStep", { defaultValue: "Insert before {n}", n });
  const options = [
    ...groups.map(n => ({ value: String(n), label: String(n) })),
    ...[...groups, groups.length + 1].map(n => ({ value: String(n - 0.5), label: insert(n) })),
  ];
  const update = (row, patch) => onChange(rows.map(item => item === row ? { ...item, ...patch } : item));
  const drop = target => ({
    onDragOver: event => event.preventDefault(),
    onDrop: event => {
      event.preventDefault();
      const name = event.dataTransfer.getData("application/x-planned-operation");
      if (rows.some(row => row.operation === name)) onChange(moveOperation(rows, name, target));
    },
  });
  const gap = n => <div {...drop(n - 0.5)} className="my-1 rounded-md border border-dashed py-1 text-center text-xs text-muted-foreground">{insert(n)}</div>;
  return <section className="space-y-2">
    <p className="text-sm">{t("manufacturing.sequenceHint", { defaultValue: "Drag the handle or choose a sequence. Drop into a step to run in parallel. Drop between steps to create a separate step." })}</p>
    {groups.map(n => <Fragment key={n}>
      {gap(n)}
      <div {...drop(n)} className="space-y-3 rounded-lg border bg-muted/30 p-3">
        <h4 className="text-sm font-semibold">{t("manufacturing.stepNumber", { defaultValue: "Step {n}", n })}</h4>
        {rows.filter(row => row.sequence_id === n).map(row => <div key={row.operation} className="space-y-2 border-t pt-2">
          <div className="flex items-center gap-2 break-all text-sm font-medium">
            <span draggable className="cursor-grab p-2" onDragStart={event => event.dataTransfer.setData("application/x-planned-operation", row.operation)}><GripVertical size={18} /></span>
            {row.operation}
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <FormField label={t("manufacturing.sequence", { defaultValue: "Sequence" })}>
              <FormSelect value={String(n)} options={options} onChange={value => value && onChange(moveOperation(rows, row.operation, Number(value)))} />
            </FormField>
            <FormField required label={t("manufacturing.workstation", { defaultValue: "Workstation" })}>
              <LinkField doctype="Workstation" value={row.workstation || ""} onChange={workstation => update(row, { workstation })} />
            </FormField>
            <FormField required label={t("manufacturing.durationMinutes", { defaultValue: "Time (minutes)" })}>
              <Input type="number" min="0" step="any" value={row.time_in_mins ?? ""} onChange={event => update(row, { time_in_mins: event.target.value })} />
            </FormField>
          </div>
        </div>)}
      </div>
    </Fragment>)}
    {gap(groups.length + 1)}
  </section>;
}
