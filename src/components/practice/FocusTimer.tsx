"use client";

import { motion } from "framer-motion";
import { Bell, BellOff, Pause, Play, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Mascot } from "@/components/brand/Mascot";
import { cn } from "@/lib/utils";

const FOCUS = [15, 25, 45] as const;
const BREAK = [5, 10] as const;
type Kind = "focus" | "break";

function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.25, 0.5].forEach((d, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = [660, 880, 1100][i]!; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.15, ctx.currentTime + d); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + d + 0.4);
      o.start(ctx.currentTime + d); o.stop(ctx.currentTime + d + 0.45);
    });
  } catch { /* audio not available: the end card still shows */ }
}

/** Pomodoro focus timer. Gives NO XP and NO study minutes. Works from an end timestamp, so it stays right even if the tab is throttled. */
export function FocusTimer() {
  const t = useTranslations("practice.focus");
  const [kind, setKind] = useState<Kind>("focus");
  const [focusMin, setFocusMin] = useState<number>(25);
  const [breakMin, setBreakMin] = useState<number>(5);
  const [total, setTotal] = useState(25 * 60);
  const [left, setLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [ended, setEnded] = useState<Kind | null>(null);
  const [sound, setSound] = useState(true);
  const endAt = useRef(0);

  const pick = (k: Kind, minutes: number) => { setRunning(false); setEnded(null); setKind(k); setTotal(minutes * 60); setLeft(minutes * 60); };
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      const rest = Math.max(0, Math.round((endAt.current - Date.now()) / 1000));
      setLeft(rest);
      if (rest === 0) { setRunning(false); setEnded(kind); if (sound) chime(); }
    }, 250);
    return () => window.clearInterval(id);
  }, [running, kind, sound]);

  const toggle = () => { if (!running) { endAt.current = Date.now() + left * 1000; setEnded(null); } setRunning((r) => !r); };
  const mm = Math.floor(left / 60), ss = left % 60;
  const R = 110, C = 2 * Math.PI * R, progress = total ? 1 - left / total : 0;
  const chip = (active: boolean) => cn("rounded-2xl px-4 py-2 font-display font-semibold transition-colors", active ? "bg-primary text-white shadow-clay" : "bg-surface-2 text-muted hover:text-ink");

  return (
    <div className="card mx-auto max-w-md p-6 text-center" data-testid="focus-timer">
      <div className="flex justify-center gap-2" role="tablist">
        <button type="button" role="tab" aria-selected={kind === "focus"} className={chip(kind === "focus")} onClick={() => pick("focus", focusMin)} data-testid="tab-focus">{t("focus")}</button>
        <button type="button" role="tab" aria-selected={kind === "break"} className={chip(kind === "break")} onClick={() => pick("break", breakMin)} data-testid="tab-break">{t("break")}</button>
      </div>
      <div className="mt-4 flex flex-wrap justify-center gap-2" aria-label={t("length")}>
        {(kind === "focus" ? FOCUS : BREAK).map((m) => (
          <button key={m} type="button" disabled={running} className={cn(chip((kind === "focus" ? focusMin : breakMin) === m), "px-3 py-1.5 text-sm disabled:opacity-60")} data-testid={`len-${m}`}
            onClick={() => { if (kind === "focus") setFocusMin(m); else setBreakMin(m); pick(kind, m); }}>{m} {t("min")}</button>
        ))}
      </div>
      <div className="relative mx-auto mt-6 h-64 w-64">
        <svg viewBox="0 0 256 256" className="h-full w-full -rotate-90" aria-hidden>
          <circle cx="128" cy="128" r={R} fill="none" strokeWidth="16" className="stroke-surface-2" />
          <motion.circle cx="128" cy="128" r={R} fill="none" strokeWidth="16" strokeLinecap="round" className={kind === "focus" ? "stroke-primary" : "stroke-mint"} strokeDasharray={C} animate={{ strokeDashoffset: C * (1 - progress) }} transition={{ duration: 0.3, ease: "linear" }} />
        </svg>
        <div className="absolute inset-0 grid place-items-center"><div><p className="font-display text-5xl font-bold tabular-nums" data-testid="timer-text" role="timer" aria-live="off">{String(mm).padStart(2, "0")}:{String(ss).padStart(2, "0")}</p><p className="text-sm text-muted">{kind === "focus" ? t("focusNow") : t("breakNow")}</p></div></div>
      </div>
      <div className="mt-5 flex items-center justify-center gap-3">
        <button type="button" onClick={toggle} data-testid="timer-toggle" className="flex items-center gap-2 rounded-2xl bg-primary px-6 py-3 font-display font-semibold text-white shadow-clay">{running ? <><Pause className="h-5 w-5" />{t("pause")}</> : <><Play className="h-5 w-5" />{left === total ? t("start") : t("resume")}</>}</button>
        <button type="button" onClick={() => pick(kind, total / 60)} aria-label={t("reset")} data-testid="timer-reset" className="grid h-12 w-12 place-items-center rounded-2xl bg-surface-2"><RotateCcw className="h-5 w-5" /></button>
        <button type="button" onClick={() => setSound((s) => !s)} aria-pressed={sound} aria-label={t("chime")} className="grid h-12 w-12 place-items-center rounded-2xl bg-surface-2">{sound ? <Bell className="h-5 w-5" /> : <BellOff className="h-5 w-5" />}</button>
      </div>
      <p className="mt-4 text-sm text-muted">{t("noXp")}</p>
      {ended && (
        <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="mt-5 rounded-3xl bg-mint/20 p-4" data-testid="timer-end">
          <Mascot size={90} mood="celebrate" className="mx-auto" />
          <p className="font-display text-lg font-bold">{ended === "focus" ? t("endFocus") : t("endBreak")}</p>
          <button type="button" onClick={() => pick(ended === "focus" ? "break" : "focus", ended === "focus" ? breakMin : focusMin)} className="mt-2 rounded-2xl bg-primary px-5 py-2 font-display font-semibold text-white shadow-clay">{ended === "focus" ? t("startBreak") : t("startFocus")}</button>
        </motion.div>
      )}
    </div>
  );
}
