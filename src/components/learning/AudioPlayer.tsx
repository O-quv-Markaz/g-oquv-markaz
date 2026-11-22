"use client";

import { Pause, Play } from "lucide-react";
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
  const toggle = () => { const el = a.current; if (!el) return; if (el.paused) void el.play(); else el.pause(); };
  return (
    <div className="rounded-3xl bg-surface p-4 shadow-soft ring-1 ring-line" data-testid="audio-player" role="group" aria-label={title}>
      <audio ref={a} src={src} preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} onLoadedMetadata={(e) => setDur(e.currentTarget.duration || 0)} />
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
    </div>
  );
}
