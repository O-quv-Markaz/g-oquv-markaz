"use client";

import { Mic, Pause, Play, Repeat, Square, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const SPEEDS = [0.75, 1, 1.25, 1.5];
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Audio with play / pause, a seek slider (keyboard friendly: arrows seek, Space toggles) and speed 0.75x-1.5x. The file comes from the authorized, Range-aware route. */
export function AudioPlayer({ src, title }: { src: string; title: string }) {
  const t = useTranslations("lrn.lib");
  const a = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [rate, setRate] = useState(1);
  useEffect(() => { if (a.current) a.current.playbackRate = rate; }, [rate]);
  // ---- shadowing: A-B repeat loop
  const [ptA, setPtA] = useState<number | null>(null);
  const [ptB, setPtB] = useState<number | null>(null);
  const [loop, setLoop] = useState(false);
  const clearLoop = () => { setPtA(null); setPtB(null); setLoop(false); };
  const loopOk = loop && ptA !== null && ptB !== null && ptB > ptA;
  const onTime = (el: HTMLAudioElement) => { setTime(el.currentTime); if (loopOk && el.currentTime >= ptB!) el.currentTime = ptA!; };
  const toggle = () => { const el = a.current; if (!el) return; if (el.paused) void el.play(); else el.pause(); };
  return (
    <div className="rounded-3xl bg-surface p-4 shadow-soft ring-1 ring-line" data-testid="audio-player" role="group" aria-label={title}>
      <audio ref={a} src={src} preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => onTime(e.currentTarget)} onLoadedMetadata={(e) => setDur(e.currentTarget.duration || 0)} />
      <div className="flex items-center gap-3">
        <button type="button" onClick={toggle} aria-label={playing ? t("pause") : t("play")} data-testid="audio-toggle" className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#2fb0d6] to-primary text-white shadow-clay">{playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 translate-x-0.5" />}</button>
        <div className="min-w-0 flex-1">
          <p className="truncate font-display font-semibold">{title}</p>
          <input type="range" min={0} max={dur || 0} step={0.1} value={Math.min(time, dur || 0)} aria-label={t("seek")} data-testid="audio-seek"
            onChange={(e) => { if (a.current) a.current.currentTime = Number(e.target.value); setTime(Number(e.target.value)); }}
            onKeyDown={(e) => { if (e.key === " ") { e.preventDefault(); toggle(); } }} className="mt-1 w-full accent-[rgb(var(--primary))]" />
          <div className="flex justify-between text-xs font-semibold text-muted"><span data-testid="audio-time">{fmt(time)}</span><span>{fmt(dur)}</span></div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={t("speed")}>
        <span className="mr-1 text-sm font-semibold text-muted">{t("speed")}</span>
        {SPEEDS.map((s) => <button key={s} type="button" role="radio" aria-checked={rate === s} onClick={() => setRate(s)} data-testid={`speed-${s}`} className={cn("rounded-full px-3 py-1 font-display text-sm font-bold", rate === s ? "bg-primary text-white" : "bg-surface-2 text-muted ring-1 ring-line hover:text-ink")}>{s}×</button>)}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line pt-3" data-testid="ab-loop" role="group" aria-label={t("abLoop")}>
        <span className="mr-1 flex items-center gap-1 text-sm font-semibold text-muted"><Repeat className="h-4 w-4" />{t("abLoop")}</span>
        <button type="button" onClick={() => { setPtA(a.current?.currentTime ?? 0); if (ptB !== null && ptB <= (a.current?.currentTime ?? 0)) setPtB(null); }} data-testid="ab-set-a" className={cn("rounded-full px-3 py-1 font-display text-sm font-bold", ptA !== null ? "bg-mint/25 text-[#058a68] dark:text-mint" : "bg-surface-2")}>{ptA !== null ? `A ${fmt(ptA)}` : t("setA")}</button>
        <button type="button" onClick={() => { const c = a.current?.currentTime ?? 0; if (ptA !== null && c > ptA) { setPtB(c); setLoop(true); } }} disabled={ptA === null} data-testid="ab-set-b" className={cn("rounded-full px-3 py-1 font-display text-sm font-bold disabled:opacity-50", ptB !== null ? "bg-mint/25 text-[#058a68] dark:text-mint" : "bg-surface-2")}>{ptB !== null ? `B ${fmt(ptB)}` : t("setB")}</button>
        <button type="button" role="switch" aria-checked={loop} disabled={ptA === null || ptB === null} onClick={() => setLoop((l) => !l)} data-testid="ab-toggle" className={cn("rounded-full px-3 py-1 font-display text-sm font-bold disabled:opacity-50", loop ? "bg-primary text-white" : "bg-surface-2")}>{loop ? t("loopOn") : t("loopOff")}</button>
        <button type="button" onClick={clearLoop} disabled={ptA === null && ptB === null} data-testid="ab-clear" className="rounded-full bg-surface-2 px-3 py-1 font-display text-sm font-bold disabled:opacity-50">{t("clearLoop")}</button>
      </div>
      <Recorder getOriginal={() => a.current} />
    </div>
  );
}

type RecState = "idle" | "recording" | "ready" | "denied" | "nomic" | "unsupported";
const MAX_REC_SEC = 60;

/** "Record yourself": MediaRecorder, max 60 s, kept ONLY in browser memory (a Blob URL). Nothing is ever uploaded. */
function Recorder({ getOriginal }: { getOriginal: () => HTMLAudioElement | null }) {
  const t = useTranslations("lrn.lib");
  const [state, setState] = useState<RecState>("idle");
  const [secs, setSecs] = useState(0);
  const [url, setUrl] = useState<string | null>(null);
  const [mine, setMine] = useState(false); // is "mine" currently playing
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<number | null>(null);
  const player = useRef<HTMLAudioElement>(null);
  const [supported, setSupported] = useState(true); // checked after mount so the server and first client render agree
  useEffect(() => setSupported(typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia), []);

  const stopTracks = () => { stream.current?.getTracks().forEach((tr) => tr.stop()); stream.current = null; };
  useEffect(() => () => { if (timer.current) window.clearInterval(timer.current); stopTracks(); if (url) URL.revokeObjectURL(url); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    if (!supported) return setState("unsupported");
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = s; chunks.current = [];
      const r = new MediaRecorder(s);
      rec.current = r;
      r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      r.onstop = () => {
        stopTracks();
        if (timer.current) { window.clearInterval(timer.current); timer.current = null; }
        const blob = new Blob(chunks.current, { type: r.mimeType || "audio/webm" });
        setUrl((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(blob); });
        setState("ready");
      };
      r.start();
      setSecs(0); setState("recording");
      timer.current = window.setInterval(() => setSecs((n) => { if (n + 1 >= MAX_REC_SEC) rec.current?.stop(); return n + 1; }), 1000);
    } catch (e) {
      const name = (e as DOMException).name;
      setState(name === "NotFoundError" || name === "OverconstrainedError" ? "nomic" : "denied");
    }
  }
  const stop = () => rec.current?.state === "recording" && rec.current.stop();
  const remove = () => { player.current?.pause(); setUrl((old) => { if (old) URL.revokeObjectURL(old); return null; }); setState("idle"); setMine(false); };
  // original first, then your recording, one after the other
  function compare() {
    const orig = getOriginal(), me = player.current;
    if (!me) return;
    me.currentTime = 0;
    if (orig) { orig.onended = null; orig.currentTime = 0; orig.onended = () => { orig.onended = null; void me.play(); }; void orig.play(); } else void me.play();
  }

  return (
    <div className="mt-3 space-y-2 border-t border-line pt-3" data-testid="recorder" data-state={state}>
      <p className="flex items-center gap-1 text-sm font-semibold text-muted"><Mic className="h-4 w-4" />{t("recordTitle")}</p>
      <p className="text-xs text-muted" data-testid="rec-privacy">{t("recordPrivacy")}</p>
      {state === "unsupported" || (!supported && state === "idle") ? <p className="rounded-2xl bg-sun/20 px-3 py-2 text-sm" role="status" data-testid="rec-unsupported">{t("recUnsupported")}</p> : null}
      {state === "denied" && <p className="rounded-2xl bg-pink/10 px-3 py-2 text-sm text-pink" role="alert" data-testid="rec-denied">{t("recDenied")}</p>}
      {state === "nomic" && <p className="rounded-2xl bg-pink/10 px-3 py-2 text-sm text-pink" role="alert" data-testid="rec-nomic">{t("recNoMic")}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {state !== "recording" && supported && <button type="button" onClick={() => void start()} data-testid="rec-start" className="flex items-center gap-2 rounded-full bg-pink px-4 py-1.5 font-display text-sm font-bold text-white"><Mic className="h-4 w-4" />{url ? t("recAgain") : t("recStart")}</button>}
        {state === "recording" && <><button type="button" onClick={stop} data-testid="rec-stop" className="flex items-center gap-2 rounded-full bg-pink px-4 py-1.5 font-display text-sm font-bold text-white"><Square className="h-4 w-4" />{t("recStop")}</button><span className="font-display text-sm font-bold text-pink" data-testid="rec-timer" role="timer"><span className="mr-1 inline-block h-2 w-2 animate-pulse rounded-full bg-pink" />{fmt(secs)} / {fmt(MAX_REC_SEC)}</span></>}
        {url && state !== "recording" && <>
          <button type="button" onClick={() => { const me = player.current; if (!me) return; if (me.paused) void me.play(); else me.pause(); }} data-testid="rec-play" className="flex items-center gap-2 rounded-full bg-surface-2 px-4 py-1.5 font-display text-sm font-bold">{mine ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}{t("recPlayMine")}</button>
          <button type="button" onClick={compare} data-testid="rec-compare" className="rounded-full bg-primary px-4 py-1.5 font-display text-sm font-bold text-white">{t("recCompare")}</button>
          <button type="button" onClick={remove} data-testid="rec-delete" className="flex items-center gap-1 rounded-full bg-surface-2 px-3 py-1.5 font-display text-sm font-bold text-pink"><Trash2 className="h-4 w-4" />{t("recDelete")}</button>
        </>}
      </div>
      {url && <audio ref={player} src={url} onPlay={() => setMine(true)} onPause={() => setMine(false)} onEnded={() => setMine(false)} />}
    </div>
  );
}
