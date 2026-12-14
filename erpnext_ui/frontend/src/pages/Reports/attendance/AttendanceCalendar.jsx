import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { get } from "../../../services/api";
import { Spinner } from "@/components/ui/spinner";
import { fetchAttendanceRows, monthDateRange } from "./attendanceReportUtils";
import {
  fetchMonthlyAttendance,
  daySetForRow,
} from "../../../utils/monthlyAttendance";

const DAY_KEYS = [
  "reports.sun",
  "reports.mon",
  "reports.tue",
  "reports.wed",
  "reports.thu",
  "reports.fri",
  "reports.sat",
];

export default function AttendanceCalendar({
  month,
  employee,
  department,
  onDateClick,
}) {
  const { t } = useTranslation();
  const [data, setData] = useState({});
  const [teamData, setTeamData] = useState({});
  const [weeklyOff, setWeeklyOff] = useState(new Set());
  const [holidays, setHolidays] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const start = new Date(month.getFullYear(), month.getMonth(), 1);
  const end = new Date(month.getFullYear(), month.getMonth() + 1, 0);

  const load = async (isActive) => {
    setLoading(true);
    setError("");
    try {
      const filters = [["attendance_date", "between", monthDateRange(month)]];

      if (employee) {
        filters.push(["employee", "=", employee]);
      }

      if (department) {
        filters.push(["department", "=", department]);
      }

      const list = await fetchAttendanceRows(get, filters);
      if (!isActive()) return;

      // SINGLE EMPLOYEE MODE
      const map = {};

      // TEAM MODE
      const teamMap = {};

      list.forEach((d) => {
        const date = d.attendance_date;

        // single
        map[date] = d.status;

        // team
        if (!teamMap[date]) {
          teamMap[date] = {
            Present: 0,
            Absent: 0,
            "Half Day": 0,
            "On Leave": 0,
          };
        }

        if (teamMap[date][d.status] !== undefined) {
          teamMap[date][d.status]++;
        }
      });

      setData(map);
      setTeamData(teamMap);

      // Weekly off + holiday dates for the selected employee (employee mode only)
      if (employee) {
        try {
          const res = await fetchMonthlyAttendance({
            year: month.getFullYear(),
            month: month.getMonth() + 1,
            employee,
          });
          if (!isActive()) return;
          const myRow = (res.rows || []).find((row) => row.employee === employee);
          setWeeklyOff(daySetForRow(myRow, "WO"));
          setHolidays(daySetForRow(myRow, "H"));
        } catch (e) {
          if (!isActive()) return;
          console.error("Failed to load weekly off / holidays:", e);
          setWeeklyOff(new Set());
          setHolidays(new Set());
        }
      } else {
        setWeeklyOff(new Set());
        setHolidays(new Set());
      }
    } catch (e) {
      if (!isActive()) return;
      console.error("Failed to load attendance:", e);
      setError(t("common.error"));
    } finally {
      if (isActive()) setLoading(false);
    }
  };

  useEffect(() => {
    // load only setStates after awaited API responses; the compiler rule
    // conservatively flags any setState-reaching call from an effect.
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load(() => active);
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, employee, department]);

  /* ================= LOADING / ERROR ================= */
  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-5">
        <Spinner className="size-5 text-primary" />
        <span className="text-sm text-muted-foreground">
          {t("common.loading")}
        </span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-destructive">
        {error}
      </div>
    );
  }

  /* ================= CALC ================= */
  const firstDayIndex = start.getDay();
  const totalDays = end.getDate();

  const statusLabel = (status) => {
    if (status === "Present") return t("reports.present");
    if (status === "Absent") return t("reports.absent");
    if (status === "Half Day") return t("reports.halfDay");
    if (status === "On Leave") return t("reports.onLeave");
    if (status === "Work From Home") return t("reports.wfh");
    return status;
  };

  const statusClass = (status) => {
    if (status === "Present")
      return "bg-emerald-500/15 text-emerald-600 ring-emerald-500/30";
    if (status === "Absent")
      return "bg-destructive/15 text-destructive ring-destructive/30";
    if (status === "Half Day")
      return "bg-amber-500/15 text-amber-600 ring-amber-500/30";
    return "bg-primary/15 text-primary ring-primary/30";
  };

  const cells = [];

  // Empty cells
  for (let i = 0; i < firstDayIndex; i++) {
    cells.push(<div key={`empty-${i}`} />);
  }

  for (let i = 1; i <= totalDays; i++) {
    const date = `${month.getFullYear()}-${String(
      month.getMonth() + 1,
    ).padStart(2, "0")}-${String(i).padStart(2, "0")}`;

    const status = data[date];
    const team = teamData[date];
    const isWeeklyOff = weeklyOff.has(date);
    const isHoliday = holidays.has(date);
    const isDayOff = isWeeklyOff || isHoliday;
    const shortStatus = { Present: "P", Absent: "A", "Half Day": "HD", "On Leave": "L", "Work From Home": "WFH" }[status] || (status ? "•" : isWeeklyOff ? "WO" : isHoliday ? "H" : "—");
    const fullStatus = status ? statusLabel(status) : isWeeklyOff ? t("reports.weeklyOff") : isHoliday ? t("reports.holiday") : t("reports.noData");
    const Cell = employee ? "button" : "div";

    cells.push(
      <Cell
        key={i}
        type={employee ? "button" : undefined}
        aria-label={employee ? `${date}: ${fullStatus}` : undefined}
        title={employee ? fullStatus : undefined}
        className={`flex min-h-[72px] min-w-0 flex-col justify-between rounded-md border border-border p-1 text-start sm:min-h-[90px] sm:rounded-lg sm:p-2 ${
          isWeeklyOff
            ? "bg-slate-500/10"
            : isHoliday
              ? "bg-teal-500/10"
              : "bg-card"
        } ${employee ? "cursor-pointer opacity-100 focus-visible:outline-2 focus-visible:outline-primary" : "cursor-default opacity-70"}`}
        onClick={() =>
          employee &&
          onDateClick &&
          onDateClick(date, employee, status, isDayOff)
        }
      >
        {/* DAY */}
        <div className="text-xs font-medium">{i}</div>

        {/* ================= MODE SWITCH ================= */}

        {/* EMPLOYEE MODE */}
        {employee ? (
          status ? (
            <div
              className={`inline-flex max-w-full items-center justify-center rounded-full px-1 py-0.5 text-[10px] font-medium sm:w-fit sm:px-2 sm:text-[11px] ${statusClass(status)}`}
            >
              <span className="sm:hidden" aria-hidden="true">{shortStatus}</span><span className="hidden sm:inline">{statusLabel(status)}</span>
            </div>
          ) : isWeeklyOff ? (
            <div className="inline-flex max-w-full items-center justify-center rounded-full bg-slate-500 px-1 py-0.5 text-[10px] font-medium text-white sm:w-fit sm:px-2 sm:text-[11px]">
              <span className="sm:hidden" aria-hidden="true">{shortStatus}</span><span className="hidden sm:inline">{t("reports.weeklyOff")}</span>
            </div>
          ) : isHoliday ? (
            <div className="inline-flex max-w-full items-center justify-center rounded-full bg-teal-500 px-1 py-0.5 text-[10px] font-medium text-white sm:w-fit sm:px-2 sm:text-[11px]">
              <span className="sm:hidden" aria-hidden="true">{shortStatus}</span><span className="hidden sm:inline">{t("reports.holiday")}</span>
            </div>
          ) : (
            <div className="text-xs text-muted-foreground">-</div>
          )
        ) : (
          /* TEAM MODE */
          <div className="min-w-0 text-[9px] leading-tight [overflow-wrap:anywhere] sm:text-[10px]">
            <div className="text-emerald-600">P: {team?.Present || 0}</div>
            <div className="text-destructive">A: {team?.Absent || 0}</div>
            <div className="text-amber-600">
              H: {team?.["Half Day"] || 0}
            </div>
            <div className="text-primary">L: {team?.["On Leave"] || 0}</div>
          </div>
        )}
      </Cell>,
    );
  }

  return (
    <div className="min-w-0 rounded-none bg-card p-1 ring-1 ring-foreground/10 sm:p-2">
      {/* WEEK HEADER */}
      <div className="mb-2 grid grid-cols-[repeat(7,minmax(0,1fr))] gap-1 text-center text-[10px] text-muted-foreground sm:gap-1.5 sm:text-xs">
        {DAY_KEYS.map((key) => (
          <div key={key} className="min-w-0 truncate" title={t(key)}>{t(key)}</div>
        ))}
      </div>

      {/* GRID */}
      <div className="grid grid-cols-[repeat(7,minmax(0,1fr))] gap-1 sm:gap-1.5">{cells}</div>
    </div>
  );
}
