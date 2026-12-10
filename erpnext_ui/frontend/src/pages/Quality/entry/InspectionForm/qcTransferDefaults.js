// Sample size counts inspected samples and is not necessarily the stock quantity.
export function qcTransferDefaults(inspection) {
  const serial = Boolean(inspection?.item_serial_no);
  const status = inspection?.status;
  return {
    accepted: serial && status === "Accepted" ? "1" : "",
    rejected: serial && status === "Rejected" ? "1" : "",
  };
}
