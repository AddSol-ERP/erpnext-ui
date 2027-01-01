import { useMasterNames } from "../useProjectNames";

// Saved operations are authoritative in minutes. Never reapply tentative dates
// to a saved row, even if the linked schedule has since changed.
export function useOperationDays(rows) {
  const hours = useMasterNames(rows.map(row => row.workstation), "Workstation", "total_working_hours");
  return row => {
    const shift = hours[row?.workstation];
    if (shift == null) return null;
    // JobCard.check_workstation_time treats an empty shift table as continuous.
    const minutes = (Number(shift) || 24) * 60;
    return {
      minutes,
      days: row.time_in_mins ? Number((row.time_in_mins / minutes).toFixed(8)) : "",
    };
  };
}
