import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, Volume2, VolumeX } from "lucide-react";
import { io } from "socket.io-client";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { getMethod, post } from "../services/api";
import { openInDesk } from "../lib/deskUrl";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const API = "method/erpnext_ui.notification_inbox.";
export default function NotificationInbox() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState(false);
  const [sound, setSound] = useState(() => localStorage.getItem("inbox-sound") === "on");
  const previous = useRef(null);
  const eventVersion = useRef(0);
  const seenEvents = useRef(new Set());
  const [dirtyInbox, setDirtyInbox] = useState(false);
  const audio = useRef(null);
  const [audioError, setAudioError] = useState(false);
  const unlockAudio = useCallback(async () => {
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) throw new Error("Audio unavailable");
      if (!audio.current || audio.current.state === "closed") audio.current = new AudioContext();
      if (audio.current.state !== "running") await audio.current.resume();
      if (audio.current.state !== "running") throw new Error("Audio blocked");
      setAudioError(false);
      return true;
    } catch { setAudioError(true); return false; }
  }, []);
  const playSound = useCallback(() => {
    const context = audio.current;
    if (!context || context.state !== "running") { setAudioError(true); return; }
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.connect(gain); gain.connect(context.destination);
    oscillator.frequency.value = 660; gain.gain.value = 0.15;
    oscillator.start(); oscillator.stop(context.currentTime + 0.18);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }, []);
  useEffect(() => {
    if (!sound) return;
    const unlock = () => { unlockAudio(); };
    document.addEventListener("pointerdown", unlock, { once: true });
    document.addEventListener("keydown", unlock, { once: true });
    return () => { document.removeEventListener("pointerdown", unlock); document.removeEventListener("keydown", unlock); };
  }, [sound, unlockAudio]);
  useEffect(() => () => { audio.current?.close(); audio.current = null; }, []);
  const refresh = useCallback(async (start = 0) => {
    const version = eventVersion.current;
    try {
      const data = await getMethod(`${API}list_notifications`, { start, limit: 20 });
      if (version !== eventVersion.current) return;
      if (previous.current !== null && data.unread > previous.current && sound) playSound();
      previous.current = data.unread;
      setUnread(data.unread); setItems(data.items || []); setOffset(start); setError(false); setDirtyInbox(false);
    } catch { setError(true); }
  }, [sound, playSound]);
  useEffect(() => {
    let socket;
    let stopped = false;
    let fallback;
    const startFallback = () => {
      if (!fallback) fallback = setInterval(() => refresh(offset), 15000);
    };
    const stopFallback = () => { clearInterval(fallback); fallback = undefined; };
    const onVisible = () => { if (document.visibilityState === "visible") refresh(offset); };
    document.addEventListener("visibilitychange", onVisible);
    const initial = setTimeout(async () => {
      refresh(offset);
      try {
        const { site } = await getMethod(`${API}realtime_config`);
        if (stopped) return;
        if (!site) throw new Error("Missing realtime site");
        const apiBase = import.meta.env.VITE_API_BASE_URL || window.location.origin;
        const origin = import.meta.env.VITE_SOCKET_URL || new URL(apiBase, window.location.origin).origin;
        socket = io(`${origin}/${encodeURIComponent(site)}`, { withCredentials: true, transports: ["websocket"] });
        socket.on("connect", () => { stopFallback(); refresh(offset); });
        socket.on("erpnext_ui_inbox", (event) => {
          if (!event?.name || seenEvents.current.has(event.name)) return;
          seenEvents.current.add(event.name);
          if (seenEvents.current.size > 500) seenEvents.current.delete(seenEvents.current.values().next().value);
          eventVersion.current += 1;
          if (previous.current !== null) {
            previous.current += 1;
            setUnread(previous.current);
          }
          setDirtyInbox(true);
          if (sound) playSound();
        });
        socket.on("disconnect", startFallback);
        socket.on("connect_error", startFallback);
      } catch { if (!stopped) startFallback(); }
    }, 0);
    return () => {
      stopped = true; clearTimeout(initial); stopFallback();
      document.removeEventListener("visibilitychange", onVisible);
      socket?.removeAllListeners();
      socket?.disconnect();
    };
  }, [refresh, offset, sound, playSound]);
  async function mark(name, all = false) {
    try { await post(`${API}mark_read`, all ? { all_items: 1 } : { name }); await refresh(offset); }
    catch { setError(true); }
  }
  async function openItem(item) {
    if (!item.read) await mark(item.name);
    if (!item.document_type || !item.document_name) return;
    setOpen(false);
    if (item.document_type === "ToDo") navigate("/ess/todo");
    else openInDesk(item.document_type, item.document_name);
  }
  async function toggleSound() {
    if (sound) {
      setSound(false); localStorage.setItem("inbox-sound", "off"); setAudioError(false);
    } else if (await unlockAudio()) {
      setSound(true); localStorage.setItem("inbox-sound", "on"); playSound();
    }
  }
  return <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next && dirtyInbox) refresh(0); }}>
    <PopoverTrigger asChild><button type="button" className="relative rounded-md p-2 hover:bg-accent" aria-label={t("inbox.title") + ` (${unread})`}>
      <Bell className="size-5" />{unread > 0 && <span className="absolute -right-1 -top-1 rounded-full bg-destructive px-1 text-[10px] text-white">{unread > 99 ? "99+" : unread}</span>}
    </button></PopoverTrigger>
    <PopoverContent align="end" className="w-[min(24rem,90vw)] p-3">
      <div className="flex items-center justify-between gap-2"><strong>{t("inbox.title")}</strong><div className="flex items-center gap-3">
        <button type="button" onClick={toggleSound} aria-label={t(sound ? "inbox.mute" : "inbox.enableSound")}>{sound ? <Volume2 size={17} /> : <VolumeX size={17} />}</button>
        <button type="button" className="text-xs underline" onClick={() => mark(null, true)}>{t("inbox.markAll")}</button>
      </div></div>
      {dirtyInbox && <button type="button" className="text-start text-sm underline" onClick={() => refresh(0)}>{t("inbox.loadNew")}</button>}
      {audioError && <p role="alert" className="text-sm text-destructive">{t("inbox.audioError")}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{t("inbox.error")}</p>}
      <div className="max-h-[60vh] overflow-y-auto divide-y">
        {items.map(item => <button type="button" key={item.name} onClick={() => openItem(item)} className={`w-full p-3 text-start hover:bg-accent ${item.read ? "" : "bg-primary/5 font-semibold"}`}><span className="block break-words">{item.subject || t("inbox.title")}</span><span className="mt-1 block text-xs font-normal text-muted-foreground">{item.creation}</span></button>)}
        {!items.length && !error && <p className="p-4 text-sm text-muted-foreground">{t("inbox.empty")}</p>}
      </div><div className="flex justify-between text-xs"><button type="button" disabled={!offset} onClick={() => refresh(Math.max(0, offset - 20))}>{t("inbox.newer")}</button><button type="button" disabled={items.length < 20} onClick={() => refresh(offset + 20)}>{t("inbox.older")}</button></div>
    </PopoverContent>
  </Popover>;
}
