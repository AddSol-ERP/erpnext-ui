import { REFERENCE_TYPES, REFERENCE_TYPES_BY_INSPECTION_TYPE } from "./inspectionTypes.js";

export function scannedInspectionParams(scan) {
  if (!scan?.item_code) throw new Error("qr.invalid");
  const params = new URLSearchParams({ item_code: scan.item_code });
  if (scan.serial_no) params.set("item_serial_no", scan.serial_no);
  if (scan.batch_no) params.set("batch_no", scan.batch_no);
  if (scan.reference_name && REFERENCE_TYPES.includes(scan.reference_type)) {
    params.set("reference_type", scan.reference_type);
    params.set("reference_name", scan.reference_name);
    if (REFERENCE_TYPES_BY_INSPECTION_TYPE.Incoming.includes(scan.reference_type)) params.set("inspection_type", "Incoming");
  }
  return params;
}
