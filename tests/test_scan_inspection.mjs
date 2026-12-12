import assert from 'node:assert/strict';
import { scannedInspectionParams } from '../erpnext_ui/frontend/src/lib/scanInspection.js';

const incoming = scannedInspectionParams({item_code: 'Plate / 1', serial_no: 'S-1', batch_no: 'B-1', reference_type: 'Purchase Receipt', reference_name: 'PR-1'});
assert.equal(incoming.get('item_code'), 'Plate / 1');
assert.equal(incoming.get('item_serial_no'), 'S-1');
assert.equal(incoming.get('batch_no'), 'B-1');
assert.equal(incoming.get('reference_name'), 'PR-1');
assert.equal(incoming.get('inspection_type'), 'Incoming');
const stock = scannedInspectionParams({item_code: 'Item', reference_type: 'Stock Entry', reference_name: 'STE-1'});
assert.equal(stock.get('inspection_type'), null);
assert.equal(stock.get('reference_name'), 'STE-1');
const invalidReference = scannedInspectionParams({item_code: 'Item', reference_type: 'Unknown', reference_name: 'X'});
assert.equal(invalidReference.get('reference_name'), null);
assert.throws(() => scannedInspectionParams({}), /qr.invalid/);
