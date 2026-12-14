import assert from 'node:assert/strict';
import { activeSessionStart, formatSessionElapsed } from '../erpnext_ui/frontend/src/pages/Production/job-cards/jobCardTimerUtils.js';
assert.equal(activeSessionStart([]), null);
assert.equal(activeSessionStart([{ from_time: '2026-12-14 09:00:00', to_time: '2026-12-14 10:00:00' }]), null);
const start = activeSessionStart([{ from_time: '2026-12-14 09:00:00' }, { from_time: '2026-12-14 09:05:00' }, { from_time: 'bad' }]);
assert.equal(start, new Date('2026-12-14T09:00:00').getTime());
assert.equal(formatSessionElapsed(start, start + 3661000), '01:01:01');
assert.equal(formatSessionElapsed(start, start - 1000), '00:00:00');
