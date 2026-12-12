// Scan the full viewfinder: a fixed crop can miss the label on small phones.
export function scannerOptions(formats) {
  const qr = formats?.QR_CODE;
  return { verbose: false, ...(qr == null ? {} : { formatsToSupport: [qr] }) };
}

export const cameraConfig = { fps: 10, videoConstraints: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } } };
