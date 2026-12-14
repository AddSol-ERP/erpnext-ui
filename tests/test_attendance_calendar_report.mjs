import assert from 'node:assert/strict';
import { monthDateRange, attendanceCounts, fetchAttendanceRows } from '../erpnext_ui/frontend/src/pages/Reports/attendance/attendanceReportUtils.js';

assert.deepEqual(monthDateRange(new Date(2026, 2, 15)), ['2026-03-01', '2026-03-31']);
assert.deepEqual(monthDateRange(new Date(2024, 1, 15)), ['2024-02-01', '2024-02-29']);
assert.deepEqual(monthDateRange(new Date(2026, 11, 15)), ['2026-12-01', '2026-12-31']);
const counts = attendanceCounts([{ statuses: { a: 'P', b: 'WFH', c: 'WO', d: 'H', e: 'HD/P', f: 'A', g: 'L', h: '' } }]);
assert.deepEqual(counts, { P: 2, A: 1, HD: 1, L: 1, WFH: 1, WO: 1, H: 1, '': 1 });
const calls = [];
const get = async (_, options) => { calls.push(options); return { data: options.limit_start === 0 ? [{ status: 'Present' }, { status: 'Absent' }] : [{ status: 'Present' }] }; };
const filters = [['attendance_date', 'between', monthDateRange(new Date(2026, 2, 15))]];
assert.equal((await fetchAttendanceRows(get, filters, 2)).length, 3);
assert.equal(calls[1].limit_start, 2);
assert.deepEqual(JSON.parse(calls[0].filters), [['attendance_date', 'between', ['2026-03-01', '2026-03-31']]]);
