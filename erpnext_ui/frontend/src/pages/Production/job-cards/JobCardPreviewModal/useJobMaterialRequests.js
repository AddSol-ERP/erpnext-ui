import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { get } from "../../../../services/api";

export function useJobMaterialRequests(jobCard) {
  const { t } = useTranslation();
  const [result, setResult] = useState({ card: "", data: [], error: "" });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!jobCard) return;
    let active = true;
    (async () => {
      try {
        const response = await get("resource/Material Request", {
          fields: JSON.stringify(["name", "status", "docstatus", "transaction_date", "per_ordered"]),
          or_filters: JSON.stringify([["job_card", "=", jobCard], ["custom_store_job_card", "=", jobCard]]),
          order_by: "modified desc", limit_page_length: 0,
        });
        const data = await Promise.all((response.data || []).map(async (request) => {
          const detail = await get(`resource/Material Request/${encodeURIComponent(request.name)}`);
          return { ...request, items: detail.data?.items || [] };
        }));
        if (active) setResult({ card: jobCard, data, error: "" });
      } catch (error) {
        if (active) setResult({ card: jobCard, data: [], error: error.message || t("production.materialRequestsLoadFailed") });
      }
    })();
    return () => { active = false; };
  }, [jobCard, t, revision]);
  return [result, () => setRevision((value) => value + 1)];
}

