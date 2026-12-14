import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";

export default function JobMaterialRequests({ requests, jobCard, itemFilter, onClearFilter }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  if (requests.card !== jobCard) return <p className="text-sm">{t("common.loading")}</p>;
  if (requests.error) return <p role="alert" className="text-sm text-destructive">{t("production.materialRequestsLoadFailed")}: {requests.error}</p>;
  if (!requests.data.length) return <p className="text-sm text-muted-foreground">{t("production.noJobMaterialRequests")}</p>;
  const visible = itemFilter ? requests.data.filter((request) => request.items.some((item) => item.item_code === itemFilter)) : requests.data;
  return <div className="space-y-2">{itemFilter && <div className="flex items-center justify-between gap-2 text-sm"><span>{t("production.requestsForItem", { item: itemFilter })}</span><Button type="button" size="sm" variant="outline" onClick={onClearFilter}>{t("production.showAllRequests")}</Button></div>}
  {!visible.length ? <p className="text-sm text-muted-foreground">{t("production.noRequestsForItem")}</p> : <div className="divide-y divide-border/50">{visible.map((request) => <button key={request.name} type="button" className="w-full space-y-1 px-1 py-3 text-start text-sm hover:bg-muted/30" onClick={() => navigate(`/store/material-request/${encodeURIComponent(request.name)}`)}>
    <span className="flex flex-wrap justify-between gap-2"><span className="min-w-0 break-words [overflow-wrap:anywhere] font-medium">{request.name}</span><span className="text-muted-foreground">{request.transaction_date} · {request.status || "—"} · {Number(request.per_ordered || 0).toLocaleString()}%</span></span>
    <span className="block break-words [overflow-wrap:anywhere] text-muted-foreground">{request.items.map((row) => `${row.item_code} (${row.qty} ${row.uom || row.stock_uom || ""})`).join(", ") || "—"}</span>
  </button>)}</div>}</div>;
}
