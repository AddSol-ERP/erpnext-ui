import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera, ImagePlus, ScanLine } from "lucide-react";
import AppModal from "../AppModal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { post } from "../../services/api";
import { frappeAssetUrl } from "../../lib/frappeAssets";
import { cameraConfig, scannerOptions } from "./scannerConfig";

let decoderPromise;
function loadDecoder() {
  if (window.Html5Qrcode) return Promise.resolve(window.Html5Qrcode);
  if (!decoderPromise) decoderPromise = new Promise((resolve, reject) => {
    // Reuse Frappe's installed scanner library; no external CDN or camera upload.
    const script = document.createElement("script");
    script.src = frappeAssetUrl(
      "/assets/frappe/node_modules/html5-qrcode/html5-qrcode.min.js",
      import.meta.env.VITE_API_BASE_URL,
      window.location.origin,
    );
    script.onload = () => window.Html5Qrcode ? resolve(window.Html5Qrcode) : reject(new Error("decoder"));
    script.onerror = reject;
    document.head.appendChild(script);
  }).catch(error => { decoderPromise = null; throw error; });
  return decoderPromise;
}

function ScanDialog({ onClose, onScan }) {
  const { t } = useTranslation();
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const scanner = useRef(null);
  const imageInput = useRef(null);
  const alive = useRef(true);
  const resolving = useRef(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const active = scanner.current;
      if (active?.isScanning) active.stop().catch(() => {});
    };
  }, []);
  const resolve = async text => {
    if (resolving.current) return;
    resolving.current = true;
    setBusy(true); setError("");
    if (scanner.current?.isScanning) await scanner.current.stop().catch(() => {});
    setCamera(false);
    try {
      const result = await post("method/erpnext_ui.item_qr.resolve_item_qr", { value: text });
      if (!alive.current) return;
      await onScan(result.message);
      if (alive.current) onClose();
    } catch (failure) {
      if (alive.current) setError(failure.message?.startsWith("qr.") ? t(failure.message) : failure.message || t("qr.invalid"));
    } finally {
      resolving.current = false;
      if (alive.current) setBusy(false);
    }
  };
  const startCamera = async () => {
    setBusy(true); setError("");
    try {
      const Decoder = await loadDecoder();
      if (!alive.current) return;
      const active = new Decoder(id, scannerOptions(window.Html5QrcodeSupportedFormats));
      scanner.current = active;
      await active.start({ facingMode: "environment" }, cameraConfig, resolve, () => {});
      if (!alive.current) { await active.stop(); return; }
      setCamera(Boolean(active.isScanning));
    } catch {
      if (alive.current) setError(t("qr.cameraFailed"));
    } finally { if (alive.current) setBusy(false); }
  };
  const scanPhoto = async (file) => {
    if (!file || resolving.current) return;
    setBusy(true); setError("");
    try {
      if (scanner.current?.isScanning) await scanner.current.stop();
      if (!alive.current) return;
      setCamera(false);
      const Decoder = await loadDecoder();
      if (!alive.current) return;
      const active = scanner.current || new Decoder(id, scannerOptions(window.Html5QrcodeSupportedFormats));
      scanner.current = active;
      const result = await active.scanFileV2(file, false);
      if (alive.current) await resolve(result.decodedText);
    } catch {
      if (alive.current) setError(t("qr.photoFailed"));
    } finally { if (alive.current) setBusy(false); }
  };
  return <AppModal show onClose={onClose} title={t("qr.scan")}>
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{t("qr.hint")}</p>
      {camera && <p className="text-xs text-muted-foreground">{t("qr.liveHint")}</p>}
      <div id={id} className="w-full" />
      <Button type="button" variant="outline" disabled={busy || camera} onClick={startCamera}><Camera />{t("qr.camera")}</Button>
      <input ref={imageInput} type="file" accept="image/*" className="hidden" aria-label={t("qr.scanPhoto")} onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; scanPhoto(file); }} />
      <Button type="button" variant="outline" disabled={busy} onClick={() => imageInput.current?.click()}><ImagePlus />{t("qr.scanPhoto")}</Button>
      <form className="flex gap-2" onSubmit={event => { event.preventDefault(); resolve(value); }}>
        <Input aria-label={t("qr.link")} value={value} onChange={event => setValue(event.target.value)} placeholder={t("qr.link")} disabled={busy} />
        <Button type="submit" disabled={busy || !value.trim()}>{t("qr.use")}</Button>
      </form>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  </AppModal>;
}

export default function ItemQrScanner({ onScan, disabled = false, open: controlledOpen, onOpenChange, hideTrigger = false }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const visible = controlledOpen === undefined ? open : controlledOpen;
  const changeOpen = (next) => { if (controlledOpen === undefined) setOpen(next); onOpenChange?.(next); };
  return <>
    {!hideTrigger && <Button type="button" variant="outline" disabled={disabled} onClick={() => changeOpen(true)}><ScanLine />{t("qr.scan")}</Button>}
    {visible && <ScanDialog onClose={() => changeOpen(false)} onScan={onScan} />}
  </>;
}
