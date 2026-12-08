import { useState } from "react";
import { useTranslation } from "react-i18next";
import AppModal from "../../components/AppModal";
import { Input } from "@/components/ui/input";

/** ERPNext Job Cards and Work Orders each refer to one production item. */
export default function FinishedGoodsDialog({ show, onClose, doc, quantity }) {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const close = () => { setSearch(""); onClose(); };
  const itemCode = doc?.production_item || "";
  const itemName = doc?.item_name || "";
  const visible = itemCode && `${itemCode} ${itemName}`.toLowerCase().includes(search.trim().toLowerCase());
  return <AppModal show={show} onClose={close} width="lg" title={t("projects.finishedGoodsTitle", { name: doc?.name || "" })}>
    <div className="space-y-3"><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("projects.searchProjectItems")} aria-label={t("projects.searchProjectItems")} />
      {!visible ? <p className="py-4 text-sm text-muted-foreground">{t("projects.noMatchingProjectItems")}</p> : <div className="overflow-x-auto"><table className="w-full text-start text-sm"><thead><tr className="border-b border-border/60 text-xs text-muted-foreground"><th className="p-2 text-start">{t("projects.itemCode")}</th><th className="p-2 text-start">{t("projects.itemDescription")}</th><th className="p-2 text-end">{t("projects.itemQuantity")}</th></tr></thead><tbody><tr className="border-b border-border/40"><td className="p-2 font-medium">{itemCode}</td><td className="p-2">{itemName || "—"}</td><td className="p-2 text-end">{quantity ?? "—"} {doc.stock_uom || ""}</td></tr></tbody></table></div>}
    </div>
  </AppModal>;
}
