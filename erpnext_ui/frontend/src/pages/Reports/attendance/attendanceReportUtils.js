/** Local calendar dates, not UTC timestamps, for Frappe Date filters. */
export function monthDateRange(month) {
  const year = month.getFullYear();
  const number = month.getMonth() + 1;
  const last = new Date(year, number, 0).getDate();
  const prefix = `${year}-${String(number).padStart(2, "0")}`;
  return [`${prefix}-01`, `${prefix}-${String(last).padStart(2, "0")}`];
}

export function normalizeStatus(code) {
  if (code === "HD/A" || code === "HD/P") return "HD";
  return code || "";
}

/** Each matrix cell belongs to one status; WFH contributes to Present. */
export function attendanceCounts(rows) {
  const counts = { P: 0, A: 0, HD: 0, L: 0, WFH: 0, WO: 0, H: 0, "": 0 };
  for (const row of rows || []) {
    for (const raw of Object.values(row.statuses || {})) {
      const code = normalizeStatus(raw);
      if (code === "WFH") { counts.WFH += 1; counts.P += 1; }
      else if (Object.hasOwn(counts, code)) counts[code] += 1;
    }
  }
  return counts;
}

/** Retrieve the complete permission-filtered result, even for large teams. */
export async function fetchAttendanceRows(get, filters, pageSize = 500) {
  const rows = [];
  let batch;
  do {
    const response = await get("resource/Attendance", {
      fields: JSON.stringify(["attendance_date", "status", "employee"]),
      filters: JSON.stringify(filters),
      order_by: "attendance_date asc, name asc",
      limit_start: rows.length,
      limit_page_length: pageSize,
    });
    batch = response.data || [];
    rows.push(...batch);
  } while (batch.length === pageSize);
  return rows;
}
