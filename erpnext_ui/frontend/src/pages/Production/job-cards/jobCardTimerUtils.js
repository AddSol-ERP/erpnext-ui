/** The current session starts at the earliest open employee time log. */
export function activeSessionStart(logs) {
  const starts = (logs || []).filter(row => row.from_time && !row.to_time)
    .map(row => new Date(String(row.from_time).replace(" ", "T")).getTime())
    .filter(Number.isFinite);
  return starts.length ? Math.min(...starts) : null;
}

export function formatSessionElapsed(start, now) {
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  const pad = number => String(number).padStart(2, "0");
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds % 3600 / 60))}:${pad(seconds % 60)}`;
}
