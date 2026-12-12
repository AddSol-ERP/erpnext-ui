import assert from "node:assert/strict";
import { cameraConfig, scannerOptions } from "../erpnext_ui/frontend/src/components/ItemQrScanner/scannerConfig.js";

assert.equal(cameraConfig.videoConstraints.facingMode, "environment");
assert.equal(cameraConfig.qrbox, undefined);
assert.deepEqual(scannerOptions({ QR_CODE: 0 }).formatsToSupport, [0]);
assert.equal(scannerOptions(undefined).formatsToSupport, undefined);
