import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { get } from "../../../../services/api";

export default function JobCardCutting({ jobCard }) {
  const { t } = useTranslation();
  const [result, setResult] = useState({ card: "", pieces: [], error: "" });

  useEffect(() => {
    let active = true;
    get("method/erpnext_ui.cutting_job_card.get_planned_pieces", { job_card: jobCard })
      .then((response) => { if (active) setResult({ card: jobCard, pieces: response.message || [], error: "" }); })
      .catch((error) => { if (active) setResult({ card: jobCard, pieces: [], error: error.message || t("production.cuttingPiecesLoadFailed") }); });
    return () => { active = false; };
  }, [jobCard, t]);

  if (result.card !== jobCard) return <p className="text-sm">{t("common.loading")}</p>;
  if (result.error) return <p role="alert" className="text-sm text-destructive">{result.error}</p>;
  return <section className="space-y-3">
    <p className="text-sm text-muted-foreground">{t("production.cuttingPiecesHelp")}</p>
    {!result.pieces.length ? <p className="text-sm text-muted-foreground">{t("production.noCuttingPieces")}</p> : result.pieces.map((piece) => <article key={piece.name} className="space-y-2 border-b border-border/50 py-3 text-sm">
      <div className="flex flex-wrap justify-between gap-2"><span className="min-w-0 break-words [overflow-wrap:anywhere] font-semibold">{piece.plan.name}</span><span className="text-muted-foreground">{t("production.cuttingPlanned")}</span></div>
      <div className="grid min-w-0 gap-2 break-words [overflow-wrap:anywhere] sm:grid-cols-2">
        <div>{t("production.cuttingSourceSerial")}: {piece.plan.source_serial_no || "—"}</div>
        <div>{t("production.cuttingWarehouse")}: {piece.plan.cutting_warehouse || "—"}</div>
        <div>{t("production.cuttingShape")}: {piece.shape || "—"}</div>
        <div>{t("production.cuttingDimensions")}: {piece.shape === "Circle" ? `Ø ${piece.diameter_mm || 0} mm` : `${piece.length_mm || 0} × ${piece.width_mm || 0} mm`}</div>
        <div>{t("production.cuttingPieceCount")}: {piece.quantity}</div>
        <div>{t("production.cuttingEstimatedWeight")}: {piece.estimated_weight_kg ?? "—"} kg</div>
        {piece.plan.pricing_uom && <div>{t("production.cuttingEstimatedQuantity")}: {piece.estimated_pricing_qty ?? "—"} {piece.plan.pricing_uom}</div>}
      </div>
    </article>)}
  </section>;
}
