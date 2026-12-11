import { cn } from "cn";
import { CONTAINER_TIER } from "../../config/containers";
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Save, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useHeader } from "../../context/HeaderContext";
import { useToast } from "../../context/ToastContext";
import FormSection from "../../components/FormSection";
import { Input } from "@/components/ui/input";
import { getMethod, post } from "../../services/api";

const GET_METHOD = "method/erpnext_ui.project_health.get_project_health_settings";
const SAVE_METHOD = "method/erpnext_ui.project_health.save_project_health_settings";
const DEFAULTS = {
  cost_warning_percent: 5,
  cost_critical_percent: 10,
  schedule_warning_days: 1,
  schedule_critical_days: 8,
  quality_pending_warning_count: 1,
  quality_rejected_critical_count: 1,
};

export default function ProjectHealthSettings() {
  const { t } = useTranslation();
  const { setHeader } = useHeader();
  const toast = useToast();
  const [form, setForm] = useState(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const saveRef = useRef(() => {});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setForm({ ...DEFAULTS, ...(await getMethod(GET_METHOD)) });
      setDirty(false);
    } catch (reason) {
      setError(reason.message || t("projects.health.settingsLoadFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    // Initial request owns its loading state, as on the other app settings pages.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const update = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setDirty(true);
    setError("");
  };

  const save = useCallback(async () => {
    setSaving(true);
    setError("");
    try {
      const saved = await post(SAVE_METHOD, { payload: JSON.stringify(form) });
      setForm({ ...DEFAULTS, ...(saved.message || {}) });
      setDirty(false);
      toast.success(t("projects.health.settingsSaved"));
    } catch (reason) {
      setError(reason.message || t("common.saveFailed"));
    } finally {
      setSaving(false);
    }
  }, [form, t, toast]);

  useEffect(() => { saveRef.current = save; }, [save]);

  useEffect(() => {
    setHeader({
      title: t("projects.health.settingsTitle"),
      subtitle: t("projects.health.settingsDescription"),
      breadcrumbs: [
        { label: t("common.home"), path: "/" },
        { label: t("projects.title"), path: "/projects" },
        { label: t("projects.health.settingsTitle") },
      ],
      actions: [
        { label: t("common.refresh"), variant: "btn-outline-primary", icon: RefreshCw, disabled: loading || saving, onClick: load },
        dirty && { label: saving ? t("common.saving") : t("common.save"), variant: "btn-primary", icon: Save, disabled: loading || saving, onClick: () => saveRef.current() },
      ].filter(Boolean),
    });
    return () => setHeader({});
  }, [dirty, load, loading, saving, setHeader, t]);

  const field = (name, label, description, step, minimum = 0) => (
    <div key={name} className="min-w-0 space-y-1.5">
      <label htmlFor={name} className="text-sm font-medium">{label}</label>
      <Input id={name} type="number" min={minimum} step={step} value={form[name]} disabled={loading || saving} onChange={(event) => update(name, event.target.value)} />
      <p className="text-xs text-muted-foreground">{description}</p>
    </div>
  );

  return (
    <div className={cn("mx-auto w-full space-y-4 px-1 pb-4", CONTAINER_TIER.read)}>
      {error ? <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</div> : null}
      {loading ? <p className="py-8 text-center text-sm text-muted-foreground">{t("common.loading")}</p> : (
        <>
          <FormSection title={t("projects.health.cost")} icon={ShieldCheck}>
            <p className="mb-4 text-sm text-muted-foreground">{t("projects.health.costSettingsHelp")}</p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {field("cost_warning_percent", t("projects.health.costWarning"), t("projects.health.costWarningHelp"), "0.1")}
              {field("cost_critical_percent", t("projects.health.costCritical"), t("projects.health.costCriticalHelp"), "0.1")}
            </div>
          </FormSection>
          <FormSection title={t("projects.health.schedule")} icon={ShieldCheck}>
            <p className="mb-4 text-sm text-muted-foreground">{t("projects.health.scheduleSettingsHelp")}</p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {field("schedule_warning_days", t("projects.health.scheduleWarning"), t("projects.health.scheduleWarningHelp"), "1")}
              {field("schedule_critical_days", t("projects.health.scheduleCritical"), t("projects.health.scheduleCriticalHelp"), "1")}
            </div>
          </FormSection>
          <FormSection title={t("projects.health.quality")} icon={ShieldCheck}>
            <p className="mb-4 text-sm text-muted-foreground">{t("projects.health.qualitySettingsHelp")}</p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {field("quality_pending_warning_count", t("projects.health.pendingWarning"), t("projects.health.pendingWarningHelp"), "1", 1)}
              {field("quality_rejected_critical_count", t("projects.health.rejectedCritical"), t("projects.health.rejectedCriticalHelp"), "1", 1)}
            </div>
          </FormSection>
        </>
      )}
    </div>
  );
}
