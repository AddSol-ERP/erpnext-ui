import assert from 'node:assert/strict';
import { jobCardPath, jobCardWorkOrderPath, cuttingPlanPath } from '../erpnext_ui/frontend/src/pages/Production/job-cards/jobCardRoutes.js';
assert.equal(jobCardPath('JC / 1'), '/production/job-cards/JC%20%2F%201');
assert.equal(jobCardWorkOrderPath('WO/1', 'PROJ 1'), '/projects/view/PROJ%201/work-order/WO%2F1/review');
assert.equal(jobCardWorkOrderPath('WO/1', ''), '/production/work-order/WO%2F1/review');
assert.equal(jobCardWorkOrderPath('', ''), '/production/job-cards');
assert.equal(cuttingPlanPath('JC/1'), '/production/Cutting%20Plan/new?job_card=JC%2F1');
