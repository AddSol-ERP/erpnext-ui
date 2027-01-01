import { productionQuantityText } from "./productionQuantity";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { get } from "../../../services/api";
import { plainText } from "../../../lib/displayText";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AttachmentsPanel } from "../../../components/Attachments";
import AppModal from "../../../components/AppModal";
import { Button } from "@/components/ui/button";
import { fetchAttachmentConfig } from "../../../lib/attachments";
import { OperationResourceSummary } from "./PlannedResources.jsx";
import { planLevelResources, resourceText } from "./plannedResourceData";

export default function OperationPlanDetails({ schedule, productionQty, projectName, scrollable = false, renderOperations }) {
  const { t } = useTranslation();
  const [state, setState] = useState({ key: "", plan: null, error: "" });
  const [attachmentsEnabled, setAttachmentsEnabled] = useState(false);
  const [attachmentScope, setAttachmentScope] = useState(null);
  const key = `${schedule.name}:${schedule.row}`;
  useEffect(() => {
    let active = true;
    get("method/erpnext_ui.operation_planning.get_sales_line_schedules", { sales_order: schedule.sales_order, sales_order_item: schedule.row })
      .then((response) => { if (active) setState({ key, plan: (response.message || []).find((plan) => plan.name === schedule.name), error: "" }); })
      .catch((error) => { if (active) setState({ key, plan: null, error: error.message }); });
    return () => { active = false; };
  }, [key, schedule.name, schedule.row, schedule.sales_order]);
  useEffect(() => {
    let active = true;
    fetchAttachmentConfig("Operation Schedule Plan").then((config) => { if (active) setAttachmentsEnabled(Boolean(config.enabled)); }).catch(() => { if (active) setAttachmentsEnabled(false); });
    return () => { active = false; };
  }, []);
  const fields = [
    [t("operationPlanning.title"), schedule.name],
    [t("manufacturing.project", { defaultValue: "Project" }), projectName],
    [t("common.customer", { defaultValue: "Customer" }), schedule.customer],
    [t("manufacturing.productionItem"), [schedule.item_code, schedule.item_name !== schedule.item_code && schedule.item_name].filter(Boolean).join(" · ")],
    [t("manufacturing.pendingSalesItem", { defaultValue: "Sales Order line" }), `${schedule.sales_order} · ${schedule.row}`],
    [t("manufacturing.qty"), <bdi dir="ltr">{productionQuantityText(schedule, productionQty ?? schedule.pending_qty ?? schedule.stock_qty)}</bdi>],
  ];
  const plan = state.key === key ? state.plan : null;
  const rows = plan?.items || [];
  const renderDetails = head => {
    const item = rows.find(row => row.operation_head === head);
    if (!item) return null;
    const approvals = [
      item.before_start_template && t("manufacturing.beforeStart") + ": " + item.before_start_template,
      item.after_work_template && t("manufacturing.afterWork") + ": " + item.after_work_template,
      item.approval_template,
    ].filter(Boolean);
    return <div className="space-y-0.5 break-words text-xs leading-4 text-muted-foreground">
      {item.description && <p>{plainText(item.description)}</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <span>{t("manufacturing.start")}: {item.start_date || "—"}</span>
        <span>{t("manufacturing.plannedEnd")}: {item.end_date || "—"}</span>
        {!!approvals.length && <span>{t("manufacturing.holdPoint")}: {approvals.join(" · ")}</span>}
        {attachmentsEnabled && <Button type="button" variant="link" size="sm" className="h-auto px-0 py-0.5 text-xs" disabled={!item.name}
          onClick={() => setAttachmentScope({ row: item.name, label: head })}>{t("attachments.open")}</Button>}
      </div>
      <OperationResourceSummary resources={plan.resources} head={head} />
    </div>;
  };
  const description = plainText(schedule.description);
  const headLabel = t("operationPlanning.title");
  return <div className="space-y-2">
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-border/60 pb-2 text-xs">{fields.map(([label, value]) => <span key={label} className="min-w-0 break-words"><span className="text-muted-foreground">{label}: </span><span className="font-medium">{value || "—"}</span></span>)}{description && ![schedule.item_code, schedule.item_name].includes(description) && <span className="min-w-0 break-words text-muted-foreground">{description}</span>}{attachmentsEnabled && <Button type="button" size="sm" variant="outline" onClick={() => setAttachmentScope({ label: schedule.name })}>{t("attachments.open")}</Button>}</div>
    {!!plan?.resources?.length && <p className="text-xs text-muted-foreground">{t("operationPlanning.resourcesReferenceHelp")}</p>}
    {planLevelResources(plan?.resources).length > 0 && <p className="break-words text-xs text-muted-foreground [overflow-wrap:anywhere]"><span className="font-medium">{t("operationPlanning.planResources")}:</span> {planLevelResources(plan?.resources).map(resourceText).join("; ")}</p>}
    <section>
      {renderOperations ? <>{state.key === key && state.error && <p role="alert">{state.error}</p>}{renderOperations(renderDetails)}</> : state.key !== key ? <p className="py-2 text-sm text-muted-foreground">{t("common.loading")}</p> : state.error ? <p role="alert" className="py-2 text-sm text-destructive">{state.error}</p> : !state.plan ? <p role="alert" className="py-2 text-sm text-destructive">{t("operationPlanning.noLinePlan")}</p> : !rows.length ? <p className="py-2 text-sm text-muted-foreground">{t("manufacturing.noOperations")}</p> : <div className={scrollable ? "mt-2 max-h-[50vh] overflow-y-auto overscroll-contain" : "mt-2"} role="region" aria-label={headLabel} tabIndex={scrollable ? 0 : undefined}>
        <div className="hidden sm:block"><Table><TableHeader className="sticky top-0 z-10 bg-card"><TableRow className="hover:bg-transparent"><TableHead className="w-12">#</TableHead><TableHead>{t("operationPlanning.title")}</TableHead><TableHead>{t("manufacturing.holdPoint", { defaultValue: "Hold Point" })}</TableHead><TableHead>{t("manufacturing.start", { defaultValue: "Start" })}</TableHead><TableHead>{t("manufacturing.plannedEnd", { defaultValue: "End" })}</TableHead>{attachmentsEnabled && <TableHead>{t("attachments.open")}</TableHead>}</TableRow></TableHeader><TableBody>{rows.map((row, index) => <TableRow key={`${row.operation_head}-${index}`} className="hover:bg-transparent"><TableCell className="align-top tabular-nums text-muted-foreground">{index + 1}</TableCell><TableCell className="align-top"><span className="font-medium">{row.operation_head}</span>{row.description && <p className="whitespace-normal break-words text-xs text-muted-foreground">{plainText(row.description)}</p>}<OperationResourceSummary resources={plan?.resources} head={row.operation_head} /></TableCell><TableCell className="align-top">{[row.before_start_template && `Before Start: ${row.before_start_template}`, row.after_work_template && `After Work: ${row.after_work_template}`, row.approval_template].filter(Boolean).join(" · ") || "—"}</TableCell><TableCell className="align-top tabular-nums">{row.start_date || "—"}</TableCell><TableCell className="align-top tabular-nums">{row.end_date || "—"}</TableCell>{attachmentsEnabled && <TableCell><Button type="button" variant="outline" size="sm" disabled={!row.name} onClick={() => setAttachmentScope({ row: row.name, label: row.operation_head })}>{t("attachments.open")}</Button></TableCell>}</TableRow>)}</TableBody></Table></div>
        <ol className="divide-y divide-border/60 sm:hidden">{rows.map((row, index) => <li key={`${row.operation_head}-${index}`} className="space-y-1 py-2 text-sm"><p className="break-words"><span className="me-2 tabular-nums text-muted-foreground">{index + 1}.</span><span className="font-medium">{row.operation_head}</span></p>{row.description && <p className="break-words text-xs text-muted-foreground">{plainText(row.description)}</p>}<OperationResourceSummary resources={plan?.resources} head={row.operation_head} /><p className="break-words text-xs text-muted-foreground">{t("manufacturing.holdPoint", { defaultValue: "Hold Point" })}: {[row.before_start_template && `Before Start: ${row.before_start_template}`, row.after_work_template && `After Work: ${row.after_work_template}`, row.approval_template].filter(Boolean).join(" · ") || "—"}</p><p className="text-xs tabular-nums text-muted-foreground">{row.start_date || "—"} – {row.end_date || "—"}</p>{attachmentsEnabled && <Button type="button" variant="outline" size="sm" disabled={!row.name} onClick={() => setAttachmentScope({ row: row.name, label: row.operation_head })}>{t("attachments.open")}</Button>}</li>)}</ol>
      </div>}
    </section>
    <AppModal show={Boolean(attachmentScope)} onClose={() => setAttachmentScope(null)} title={`${t("attachments.open")} · ${attachmentScope?.label || ""}`} width="lg">{attachmentScope && <AttachmentsPanel doctype="Operation Schedule Plan" docname={schedule.name} scheduleItem={attachmentScope.row} readOnly />}</AppModal>
  </div>;
}
