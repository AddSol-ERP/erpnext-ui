import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Timer } from "lucide-react";
import { activeSessionStart, formatSessionElapsed } from "./jobCardTimerUtils";

export default function JobCardTimer({ logs }) {
  const { t } = useTranslation();
  const start = activeSessionStart(logs);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (start == null) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [start]);
  if (start == null) return null;
  return <div className="flex items-center gap-2 border-b border-border/60 px-4 py-2 text-sm text-muted-foreground"><Timer className="size-4" aria-hidden="true" /><span>{t("production.currentSession")}</span><time className="font-medium tabular-nums text-foreground">{formatSessionElapsed(start, Math.max(now, start))}</time></div>;
}
