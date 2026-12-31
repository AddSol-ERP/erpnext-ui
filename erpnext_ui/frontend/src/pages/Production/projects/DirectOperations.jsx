import { Fragment, useState } from "react";
import { GripVertical, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import AppModal from "../../../components/AppModal";
import LinkField from "../../../components/LinkField";
import FormSelect from "../../../components/FormSelect";
import { FormField } from "../../../components/FormField";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { moveOperation, normalizeSequence, operationKey } from "./operationSequence";

function AddOperationModal({ available, onAdd, onClose }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(null);
  const term = query.trim().toLocaleLowerCase();
  const matches = available.filter(item => [item.operation, item.custom_operation_head]
    .some(value => value?.toLocaleLowerCase().includes(term)));
  return <AppModal show onClose={onClose} title={t("manufacturing.addOperation")} width="md"
    footer={<>
      <Button type="button" variant="outline" onClick={onClose}>{t("common.cancel")}</Button>
      <Button type="button" disabled={!matches.includes(selected)} onClick={() => onAdd(selected)}>
        <Plus />{t("manufacturing.addOperation")}
      </Button>
    </>}>
    <div className="sticky top-0 z-10 bg-card pb-2">
      <Input type="search" value={query} aria-label={t("common.search")} placeholder={t("common.searchPlaceholder")}
        onChange={event => { setQuery(event.target.value); setSelected(null); }} />
    </div>
    <fieldset className="space-y-1">
      <legend className="sr-only">{t("manufacturing.chooseOperation")}</legend>
      {matches.map(item => <label key={item.operation || operationKey(item)}
        className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm hover:bg-muted has-checked:border-primary has-checked:bg-primary/5">
        <input type="radio" name="direct-operation" checked={selected === item} onChange={() => setSelected(item)} />
        <span className="min-w-0 [overflow-wrap:anywhere]">
          <span className="block font-medium">{item.operation || item.custom_operation_head}</span>
          {item.operation && item.custom_operation_head && item.operation !== item.custom_operation_head &&
            <span className="block text-xs text-muted-foreground">{item.custom_operation_head}</span>}
        </span>
      </label>)}
      {!matches.length && <p role="status" className="py-4 text-center text-sm text-muted-foreground">{t("common.noResults")}</p>}
    </fieldset>
  </AppModal>;
}

export default function DirectOperations({ rows, catalog, canEditList, renderDetails, error, onChange, orderView }) {
  const { t } = useTranslation();
  const movable = !orderView || orderView.movable;
  const [adding, setAdding] = useState(false);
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
  const drop = target => movable ? ({
    onDragOver: event => event.preventDefault(),
    onDrop: event => {
      event.preventDefault();
      setDragging(false);
      const name = event.dataTransfer.getData("application/x-planned-operation");
      if (rows.some(row => operationKey(row) === name)) onChange(moveOperation(rows, name, target));
    },
  }) : {};
  const gap = n => dragging && <div key="gap" {...drop(n - 0.5)} className="my-1 rounded-md border border-dashed py-1 text-center text-xs text-muted-foreground">{insert(n)}</div>;
  return <section className="space-y-1.5">
    {movable && <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center">
      <p className="flex-1 text-xs leading-4 text-muted-foreground">{t("manufacturing.sequenceHint", { defaultValue: "Drag the handle or choose a sequence. Drop into a step to run in parallel. Drop between steps to create a separate step." })}</p>
      {canEditList && <Button type="button" size="sm" className="w-full shrink-0 sm:w-auto" disabled={!available.length}
        onClick={() => setAdding(true)}><Plus />{t("manufacturing.addOperation")}</Button>}
    </div>}
    {!orderView && !canEditList && <p role="status" className="text-sm text-muted-foreground">{t("manufacturing.previewUpgrade")}</p>}
    {adding && canEditList && <AddOperationModal available={available} onClose={() => setAdding(false)}
      onAdd={item => {
        onChange([...rows, { ...item, sequence_id: groups.length + 1 }]);
        setAdding(false);
      }} />}
    {groups.map(n => <Fragment key={n}>
      {gap(n)}
      <div key="group" {...drop(n)} className="divide-y rounded-md border bg-muted/20">
        {rows.filter(row => row.sequence_id === n).map(row => <div key={operationKey(row)}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1.5 px-2 py-1.5 lg:grid-cols-[minmax(0,1fr)_minmax(27rem,46%)_auto]">
          <div className="flex min-w-0 items-start gap-1">
            {movable && <span draggable className="flex size-8 shrink-0 cursor-grab items-center justify-center text-muted-foreground active:cursor-grabbing"
              onDragEnd={() => setDragging(false)}
              onDragStart={event => {
                event.dataTransfer.setData("application/x-planned-operation", operationKey(row));
                setDragging(true);
              }}><GripVertical size={16} /></span>}
            <div className="min-w-0 flex-1 space-y-0.5 pt-1 [overflow-wrap:anywhere]">
              <div className="text-sm font-medium leading-5">
                <span className="me-1.5 inline-block rounded bg-muted px-1.5 text-xs font-semibold tabular-nums">
                  {t("manufacturing.stepNumber", { defaultValue: "Step {n}", n })}
                </span>
                {row.custom_operation_head || row.operation}
                {!row.choices && row.custom_operation_head && row.custom_operation_head !== row.operation &&
                  <span className="text-muted-foreground"> · {row.operation}</span>}
              </div>
              {renderDetails(row.custom_operation_head, row)}
              {row.choices && <FormField required label={t("manufacturing.chooseOperation")}>
                <FormSelect value={row.operation || ""} placeholder={t("manufacturing.chooseOperation")}
                  options={row.choices.filter(choice => !rows.some(other => other !== row && other.operation === choice.operation)).map(choice => choice.operation)}
                  onChange={value => update(row, row.choices.find(choice => choice.operation === value) ||
                    { operation: null, workstation: null, time_in_mins: null })} />
                <p className="mt-1 text-xs text-muted-foreground">{t(!row.choices.length ? "manufacturing.noOperationChoice" :
                  row.unmapped ? "manufacturing.unmappedHead" : "manufacturing.multipleMappings")}</p>
              </FormField>}
            </div>
          </div>
          {orderView?.actions?.(row)}
          {canEditList && <Button type="button" size="sm" variant="ghost"
            className="col-start-2 row-start-1 size-9 p-0 text-destructive lg:col-start-3 lg:mt-4"
            aria-label={t("manufacturing.removeOperation") + " " + (row.operation || row.custom_operation_head)}
            title={t("manufacturing.removeOperation")}
            onClick={() => onChange(normalizeSequence(rows.filter(item => item !== row)))}>
            <Trash2 size={16} />
          </Button>}
          <div className="col-span-full grid min-w-0 grid-cols-2 items-end gap-1.5 sm:grid-cols-[6rem_minmax(0,1fr)_8rem] lg:col-span-1 lg:col-start-2 lg:row-start-1">
            {movable && <FormField className="min-w-0 sm:col-start-1 sm:row-start-1" label={t("manufacturing.sequence", { defaultValue: "Sequence" })}>
              <FormSelect value={String(n)} options={options} onChange={value => value && onChange(moveOperation(rows, operationKey(row), Number(value)))} />
            </FormField>}
            {orderView ? orderView.fields(row) : <>
            <FormField className="col-span-2 row-start-1 min-w-0 sm:col-span-1 sm:col-start-2" required label={t("manufacturing.workstation", { defaultValue: "Workstation" })}>
              <LinkField disabled={!row.operation} doctype="Workstation" value={row.workstation || ""} onChange={workstation => update(row, { workstation })} />
            </FormField>
            <FormField className="min-w-0" required label={t("manufacturing.estimatedDays")}>
              <Input disabled={!row.operation} type="number" aria-label={t("manufacturing.estimatedDays")} min="0" step="any" value={row.estimated_days ?? ""} onChange={event => update(row, { estimated_days: event.target.value })} />
            </FormField>
            </>}
          </div>
        </div>)}
      </div>
    </Fragment>)}
    {!!rows.length && gap(groups.length + 1)}
    {!rows.length && <p role="alert" className="text-sm text-destructive">{t("manufacturing.requireOperation")}</p>}
  </section>;
}
