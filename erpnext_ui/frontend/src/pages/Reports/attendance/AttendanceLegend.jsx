import { useTranslation } from "react-i18next";

const LEGEND = [
  {
    labelKey: "reports.present",
    className: "bg-success/15 text-success ring-success/30",
  },
  {
    labelKey: "reports.absent",
    className: "bg-destructive/15 text-destructive ring-destructive/30",
  },
  {
    labelKey: "reports.halfDay",
    className: "bg-warning/15 text-warning ring-warning/30",
  },
  {
    labelKey: "reports.leave",
    className: "bg-primary/15 text-primary ring-primary/30",
  },
  {
    labelKey: "reports.weeklyOff",
    className:
      "inline-flex h-5 w-fit shrink-0 items-center justify-center rounded-full bg-cat-weekoff px-2 py-0.5 text-xs font-medium text-white",
  },
  {
    labelKey: "reports.holiday",
    className:
      "inline-flex h-5 w-fit shrink-0 items-center justify-center rounded-full bg-cat-holiday px-2 py-0.5 text-xs font-medium text-white",
  },
];

export default function AttendanceLegend() {
  const { t } = useTranslation();

  return (
    <div className="mb-3 flex flex-wrap gap-2">
      {LEGEND.map((item) => (
        <span
          key={item.labelKey}
          className={
            item.className ||
            "inline-flex h-5 w-fit shrink-0 items-center justify-center rounded-full px-2 py-0.5 text-xs font-medium"
          }
        >
          {t(item.labelKey)}
        </span>
      ))}
    </div>
  );
}
