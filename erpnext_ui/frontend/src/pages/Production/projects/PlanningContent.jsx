import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CalendarRange, Factory, GanttChart, Package } from "lucide-react";
import FormSection from "../../../components/FormSection";
import { FormField } from "../../../components/FormField";
import FormSelect from "../../../components/FormSelect";
import PlanningWarehouseFields from "./PlanningWarehouseFields";
import PlanCreationActions from "./PlanCreationActions";
import DataTable from "../../../components/List/DataTable";
import { StatusBadge } from "../../../components/List/StatusBadge";
import { statusTone } from "../../../components/List/statusTones";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Timeline from "./Timeline";
import OperationScheduleReference from "./OperationScheduleReference";

function PlanningSection(props) {
  return <FormSection {...props} hoverable={false} className="overflow-visible bg-transparent p-0 ring-0 [&>div:first-child>div:first-child]:flex [&>div:first-child>div:first-child]:items-start [&>div:first-child>div:first-child]:gap-2" />;
}

export default function PlanningContent({ step = "plans", data, schedule, source, sourceName, start, warehouses, preview, busy,
  onSource, onSourceName, onStart, onWarehouse, onCreateBom, onCreateOrders, onOrder, onJob,
  onResumeBom, onResumeWorkOrder, orderPlan, onAllOrders, bomItems = [], onBomItems,
  qty, onQty, requestItems = [], requestItem, onRequestItem, requestLoading, pendingItems = [], salesLine, onSalesLine, canCreatePlan, onCreateDetails }) {
  const { t } = useTranslation();
  const [editingWarehouses, setEditingWarehouses] = useState(false);
  const options = source === "BOM" ? data.boms.filter((bom) => bom.docstatus === 1) : data.material_requests;
  const field = (key, children, required = true) => <FormField name={key} label={t(`manufacturing.${key}`)} required={required}>{children}</FormField>;
  const text = (value) => <span className="text-xs text-muted-foreground">{value ?? "—"}</span>;
  const number = (value) => <span className="text-xs tabular-nums">{value ?? "—"}</span>;
  const createAction = (plan) => <Button size="sm" variant="outline" disabled={busy || Number(plan.docstatus) !== 1 || !warehouses.source || !warehouses.wip || !warehouses.fg || data.work_orders.some((wo) => wo.production_plan === plan.name)} onClick={() => onCreateOrders(plan)}>{t("manufacturing.createOrders")}</Button>;
  const orderPlans = orderPlan ? data.plans.filter((plan) => plan.name === orderPlan) : data.plans;
  const visibleOrders = orderPlan ? data.work_orders.filter((order) => order.production_plan === orderPlan) : data.work_orders;
  return <>
    {step === "plans" && <PlanningSection title={t("manufacturing.plan")} description={t("manufacturing.materialHelp")} icon={CalendarRange} action={<PlanCreationActions disabled={!canCreatePlan} onOpen={onCreateDetails} />} actionClassName="w-full justify-center md:w-auto md:justify-end" headerClassName="border-b border-border pb-2">
      {data.planning_mode === "BOM-based" && <p className="mb-3 text-xs text-muted-foreground">{t("manufacturing.planningMode")}: <span className="font-medium text-foreground">{t("manufacturing.bomBasedMode")}</span></p>}
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
        {field("source", <FormSelect id="source" value={source} disabled={busy || !!schedule} onChange={onSource} placeholder={t("manufacturing.chooseSource")} options={["BOM", "Material Request"].map((value) => ({ value, label: t(`manufacturing.sources.${value}`) }))} />)}
        {source === "BOM" && <FormField label={t("manufacturing.bom")} required><FormSelect value={bomItems[0]?.bom || ""} disabled={busy} placeholder={t("manufacturing.select")} options={options.filter((bom) => !schedule || bom.item === schedule.item_code).map((bom) => ({ value: bom.name, label: `${bom.item || "—"} · ${bom.name}` }))} onChange={(value) => onBomItems([{ ...bomItems[0], bom: value }])} /></FormField>}
        {source === "BOM" && bomItems[0]?.bom && <FormField label={t("manufacturing.pendingSalesItem")} required><FormSelect value={salesLine || ""} disabled={busy || !!schedule} placeholder={t("manufacturing.select")} options={pendingItems.map((row) => ({ value: row.row, label: `${row.sales_order} · ${row.item_code} · ${row.row} · ${row.pending_qty} ${row.stock_uom || ""}` }))} onChange={onSalesLine} />{salesLine && <p className="text-xs text-muted-foreground">{t("manufacturing.pendingProductionQuantity", { qty: pendingItems.find((row) => row.row === salesLine)?.pending_qty, uom: pendingItems.find((row) => row.row === salesLine)?.stock_uom })}</p>}</FormField>}
        {source === "Material Request" && field("sourceDocument", <FormSelect id="sourceDocument" value={sourceName} disabled={busy} onChange={onSourceName} placeholder={t("manufacturing.select")} options={options.map((row) => row.name)} />)}
        {source === "Material Request" && sourceName && <FormField label={t("manufacturing.productionItem")} required><FormSelect value={requestItem || ""} disabled={busy || requestLoading} placeholder={t("manufacturing.select")} options={requestItems.map((row) => ({ value: row.name, label: `${row.item_code} · ${row.item_name || row.item_code} · ${row.pending} ${row.stock_uom || ""}` }))} onChange={onRequestItem} />{!requestLoading && !requestItems.length && <p className="text-xs text-muted-foreground">{t("manufacturing.noRequestItems")}</p>}</FormField>}
        {source === "BOM" && bomItems[0]?.bom && <FormField label={t("manufacturing.qty")} required><Input type="number" min="0.001" step="any" value={bomItems[0]?.qty ?? 1} disabled={busy} onChange={(event) => onBomItems([{ ...bomItems[0], qty: event.target.value }])} /></FormField>}
        {source === "Material Request" && requestItem && <FormField label={t("manufacturing.productionQuantity")} required><Input type="number" min="0" step="any" value={qty} disabled={busy} onChange={(event) => onQty(event.target.value)} /></FormField>}
      </div>
      {source === "BOM" && <div className="mt-3 flex flex-wrap items-center gap-3"><Button type="button" variant="outline" size="sm" disabled={busy} onClick={onCreateBom}>{t("manufacturing.createBom")}</Button>
        {!!data.draft_boms?.length && <details><summary className="cursor-pointer text-sm text-primary">{t("manufacturing.draftBoms")} ({data.draft_boms.length})</summary><div className="space-y-2 pt-2">{data.draft_boms.map((bom) => <div key={bom.name} className="flex flex-wrap items-center gap-2 text-sm"><span>{bom.name} · {bom.item || "—"}</span><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onResumeBom(bom.name)}>{t("manufacturing.resumeBom")}</Button></div>)}</div></details>}
      </div>}
      {source === "BOM" && <OperationScheduleReference project={data.project.name} salesOrder={pendingItems.find((row) => row.row === salesLine)?.sales_order} salesOrderItem={salesLine} selectedPlan={schedule?.name} />}
      {source === "Material Request" && requestItem && (requestItems.find((row) => row.name === requestItem)?.sales_order && requestItems.find((row) => row.name === requestItem)?.sales_order_item
        ? <OperationScheduleReference project={data.project.name} salesOrder={requestItems.find((row) => row.name === requestItem).sales_order} salesOrderItem={requestItems.find((row) => row.name === requestItem).sales_order_item} />
        : <p className="mt-3 text-xs text-muted-foreground">{t("operationPlanning.unresolvedRequestLine")}</p>)}
      {((source === "BOM" && bomItems[0]?.bom) || (source === "Material Request" && sourceName && requestItem)) && <div className="mt-4 grid gap-x-4 gap-y-3 border-t border-border/60 pt-4 sm:grid-cols-2 xl:grid-cols-3">
        {field("start", <Input id="start" type="datetime-local" value={start} disabled={busy} onChange={(event) => onStart(event.target.value)} />)}
        <PlanningWarehouseFields company={data.project.company} warehouses={warehouses} onChange={onWarehouse} disabled={busy} requireWip={!!schedule} />
      </div>}
    </PlanningSection>}
    {step === "plans" && preview && <details open className="border border-border/60 p-3"><summary className="cursor-pointer text-sm font-semibold">{t("manufacturing.requirementsSummary")}</summary><div className="mt-3 space-y-3">
      <PlanningSection title={t("manufacturing.preview")} icon={Factory}>
        <div className="overflow-x-auto"><DataTable data={preview.po_items} rowKey={(row, index) => row.name || index} columns={[
          { id: "item", header: t("manufacturing.item"), cell: (row) => <span className="font-medium">{row.item_code}</span> },
          { id: "bom", header: t("manufacturing.bom"), cell: (row) => text(row.bom_no) },
          { id: "qty", header: t("manufacturing.qty"), cell: (row) => number(`${row.planned_qty} ${row.stock_uom || ""}`) },
        ]} /></div>
      </PlanningSection>
      <div className="border-t border-border/60 pt-3"><PlanningSection title={t("manufacturing.rawMaterials")} icon={Package}>
        <div className="overflow-x-auto"><DataTable data={preview.mr_items} rowKey={(row, index) => row.name || index} columns={[
          { id: "item", header: t("manufacturing.item"), cell: (row) => <span className="font-medium">{row.item_code}</span> },
          { id: "required", header: t("manufacturing.required"), cell: (row) => number(row.required_bom_qty) },
          { id: "available", header: t("manufacturing.available"), cell: (row) => number(row.actual_qty) },
          { id: "quantity", header: t("manufacturing.plannedPurchase"), cell: (row) => number(row.quantity) },
          { id: "uom", header: t("manufacturing.uom"), cell: (row) => text(row.uom || row.stock_uom) },
        ]} /></div>
      </PlanningSection></div>
    </div></details>}
    {step === "orders" && <PlanningSection title={<span className="flex flex-wrap items-baseline gap-2"><span>{t("manufacturing.orders")}</span>{orderPlan && <span className="font-normal text-muted-foreground">· {orderPlan}</span>}</span>} icon={Factory}>
      {orderPlan && !orderPlans.length && <p role="alert" className="text-sm text-destructive">{t("manufacturing.planUnavailable")}</p>}
      {orderPlans.some((plan) => Number(plan.docstatus) === 1 && !data.work_orders.some((wo) => wo.production_plan === plan.name)) && <div className="space-y-3">
        <p className="text-sm text-muted-foreground">{t("manufacturing.orderWarehouseHelp")}</p>
        {editingWarehouses || !warehouses.source || !warehouses.wip || !warehouses.fg ? <div className="grid gap-3 sm:grid-cols-3"><PlanningWarehouseFields company={data.project.company} warehouses={warehouses} onChange={onWarehouse} disabled={busy} requireWip /></div> : <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">{["source", "wip", "fg"].map((key) => <span key={key}><strong>{t(`manufacturing.${key}Warehouse`)}:</strong> {warehouses[key]}</span>)}<Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setEditingWarehouses(true)}>{t("common.edit")}</Button></div>}
        {orderPlans.filter((plan) => Number(plan.docstatus) === 1 && !data.work_orders.some((wo) => wo.production_plan === plan.name)).map((plan) => <div key={plan.name} className="flex flex-wrap items-center gap-2">{!orderPlan && <span className="text-sm font-medium">{plan.name}</span>}{createAction(plan)}</div>)}
      </div>}
      {visibleOrders.length > 0 && <div className="divide-y divide-border">{visibleOrders.map((wo) => <button key={wo.name} type="button" disabled={busy} className="flex w-full min-w-0 flex-wrap items-center justify-between gap-3 px-2 py-3 text-start hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50" onClick={() => Number(wo.docstatus) === 0 ? onResumeWorkOrder(wo.name, wo.production_plan) : onOrder(wo)}>
        <span className="min-w-0"><span className="block break-words text-sm font-semibold">{wo.name}</span><span className="block break-words text-xs text-muted-foreground">{wo.production_item || "—"} · {wo.produced_qty || 0} / {wo.qty ?? "—"}</span>{!orderPlan && wo.production_plan && <span className="block break-words text-xs text-muted-foreground">{wo.production_plan}</span>}</span>
        <span className="flex items-center gap-2"><StatusBadge tone={statusTone(wo.status)}>{wo.status}</StatusBadge><span className="text-sm font-medium text-primary">{t(Number(wo.docstatus) === 0 ? "common.edit" : "production.reviewWorkOrder")}</span></span>
      </button>)}</div>}
      {(!orderPlan || orderPlans.length > 0) && !visibleOrders.length && !orderPlans.some((plan) => Number(plan.docstatus) === 1 && !data.work_orders.some((wo) => wo.production_plan === plan.name)) && <p className="text-sm text-muted-foreground">{t("manufacturing.noOrders")}</p>}
      {orderPlan && <Button type="button" variant="ghost" size="sm" className="mt-3" onClick={onAllOrders}>{t("manufacturing.allWorkOrders")}</Button>}
    </PlanningSection>}
    {step === "timeline" && <PlanningSection title={t("manufacturing.timeline")} icon={GanttChart}>
      <Timeline orders={data.work_orders} cards={data.job_cards} onOrder={onOrder} onJob={onJob} />
    </PlanningSection>}
  </>;
}
