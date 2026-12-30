import { Fragment, useState } from "react";
import { GripVertical } from "lucide-react";
import { useTranslation } from "react-i18next";
import LinkField from "../../../components/LinkField";
import FormSelect from "../../../components/FormSelect";
import { FormField } from "../../../components/FormField";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { moveOperation, normalizeSequence, operationKey } from "./operationSequence";

export default function DirectOperations({ rows, catalog, renderDetails, error, onChange }) {
  const { t } = useTranslation();
  const [dragging, setDragging] = useState(false);
  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (!catalog.length && !rows.length) return <p role="status">{t("common.loading")}</p>;
  const available = catalog.filter(candidate => !rows.some(row =>
    operationKey(row) === operationKey(candidate) || (candidate.operation && candidate.operation === row.operation)));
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
      setDragging(false);
      const name = event.dataTransfer.getData("application/x-planned-operation");
      if (rows.some(row => operationKey(row) === name)) onChange(moveOperation(rows, name, target));
    },
  });
  const gap = n => dragging && <div key="gap" {...drop(n - 0.5)} className="my-1 rounded-md border border-dashed py-1 text-center text-xs text-muted-foreground">{insert(n)}</div>;
  return <section className="space-y-2">
    <p className="text-sm">{t("manufacturing.sequenceHint", { defaultValue: "Drag the handle or choose a sequence. Drop into a step to run in parallel. Drop between steps to create a separate step." })}</p>
    {groups.map(n => <Fragment key={n}>
      {gap(n)}
      <div key="group" {...drop(n)} className="space-y-3 rounded-lg border bg-muted/30 p-3">
        <h4 className="text-sm font-semibold">{t("manufacturing.stepNumber", { defaultValue: "Step {n}", n })}</h4>
        {rows.filter(row => row.sequence_id === n).map(row => <div key={operationKey(row)} className="space-y-2 border-t pt-2">
          <div className="flex items-center gap-2 break-all text-sm font-medium">
            <span draggable className="cursor-grab p-2" onDragEnd={() => setDragging(false)}
              onDragStart={event => {
                event.dataTransfer.setData("application/x-planned-operation", operationKey(row));
                setDragging(true);
              }}><GripVertical size={18} /></span>
            <span className="flex-1">{row.custom_operation_head || row.operation}
              {!row.choices && row.custom_operation_head && row.custom_operation_head !== row.operation && <span className="text-muted-foreground"> · {row.operation}</span>}
            </span>
            <Button type="button" size="sm" variant="ghost" className="text-destructive"
              onClick={() => onChange(normalizeSequence(rows.filter(item => item !== row)))}>
              {t("manufacturing.removeOperation")}
            </Button>
          </div>
          {renderDetails(row.custom_operation_head)}
          {row.choices && <FormField required label={t("manufacturing.chooseOperation")}>
            <FormSelect value={row.operation || ""} placeholder={t("manufacturing.chooseOperation")}
              options={row.choices.filter(choice => !rows.some(other => other !== row && other.operation === choice.operation)).map(choice => choice.operation)}
              onChange={value => update(row, row.choices.find(choice => choice.operation === value) ||
                { operation: null, workstation: null, time_in_mins: null })} />
            <p className="mt-1 text-xs text-muted-foreground">{t(!row.choices.length ? "manufacturing.noOperationChoice" :
              row.unmapped ? "manufacturing.unmappedHead" : "manufacturing.multipleMappings")}</p>
          </FormField>}
          <div className="grid gap-2 sm:grid-cols-3">
            <FormField label={t("manufacturing.sequence", { defaultValue: "Sequence" })}>
              <FormSelect value={String(n)} options={options} onChange={value => value && onChange(moveOperation(rows, operationKey(row), Number(value)))} />
            </FormField>
            <FormField required label={t("manufacturing.workstation", { defaultValue: "Workstation" })}>
              <LinkField disabled={!row.operation} doctype="Workstation" value={row.workstation || ""} onChange={workstation => update(row, { workstation })} />
            </FormField>
            <FormField required label={t("manufacturing.durationMinutes", { defaultValue: "Time (minutes)" })}>
              <Input disabled={!row.operation} type="number" min="0" step="any" value={row.time_in_mins ?? ""} onChange={event => update(row, { time_in_mins: event.target.value })} />
            </FormField>
          </div>
        </div>)}
      </div>
    </Fragment>)}
    {!!rows.length && gap(groups.length + 1)}
    {!rows.length && <p role="alert" className="text-sm text-destructive">{t("manufacturing.requireOperation")}</p>}
    <FormField label={t("manufacturing.addOperation")}>
      <FormSelect value="" disabled={!available.length} placeholder={t("manufacturing.chooseOperation")}
        options={available.map((item, index) => ({ value: String(index), label: item.operation || item.custom_operation_head }))}
        onChange={value => {
          const item = available[value];
          if (item) onChange([...rows, { ...item, sequence_id: groups.length + 1 }]);
        }} />
    </FormField>
  </section>;
}
