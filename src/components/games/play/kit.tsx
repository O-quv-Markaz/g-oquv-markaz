"use client";

import { Eye, Pause, Play } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { MatchConfig } from "@/lib/game-schema";
import { cn } from "@/lib/utils";
import { beep } from "./sound";
import { useCountUp } from "./fx";

export interface PlayTeam { id: string; name: string; color: string; startScore: number; members: string[] }
export interface PlayQuestion { text: string; answer: string; points: number; difficulty: number; category: string }
export interface PlayData {
  id: string; type: string; status: string; config: MatchConfig; state: Record<string, unknown>;
  competition: { id: string; title: string; level: string };
  teams: PlayTeam[]; questions: Record<string, PlayQuestion>; categories: Record<string, string>;
}
export interface GameProps<S> { data: PlayData; state: S; update: (next: S) => void; finish: () => void; finishing: boolean }

/** Keyboard for a game: Space and the digits 0-9 (ignored while typing in a field). */
export function useKeys(handler: (key: string) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === " " || /^[0-9]$/.test(e.key)) { if (e.key === " ") e.preventDefault(); ref.current(e.key); }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
}

/** Counts down from `seconds` as soon as it is shown (key it by the question). 0 seconds = no timer. */
export function Timer({ seconds }: { seconds: number }) {
  const t = useTranslations("games");
  const [left, setLeft] = useState(seconds);
  const [running, setRunning] = useState(true);
  useEffect(() => {
    if (!running || left <= 0) return;
    const id = setTimeout(() => { setLeft((l) => l - 1); if (left <= 6) beep(left === 1 ? "wrong" : "tick"); }, 1000);
    return () => clearTimeout(id);
  }, [running, left]);
  if (seconds <= 0) return null;
  return (
    <div className="flex items-center gap-3" data-testid="game-timer">
      <div className={cn("grid h-24 w-24 place-items-center rounded-full border-8 font-display text-4xl font-extrabold tabular-nums", left <= 5 ? "border-pink text-pink motion-safe:animate-pulse" : "border-sun text-sun")} aria-live="off" role="timer" aria-label={t("play.timeLeft")}>{left}</div>
      <button type="button" onClick={() => setRunning(!running)} aria-label={running ? t("play.pause") : t("play.resume")} className="grid h-12 w-12 place-items-center rounded-2xl bg-white/15 hover:bg-white/25">{running ? <Pause className="h-6 w-6" /> : <Play className="h-6 w-6" />}</button>
    </div>
  );
}

/** One large question: category, points, text, the timer, and the answer once it is revealed. */
export function QuestionPanel({ q, seconds, revealed, onReveal, label, children, delayText }: { q: PlayQuestion; seconds: number; revealed: boolean; onReveal: () => void; label?: string; children?: ReactNode; delayText?: boolean }) {
  const t = useTranslations("games");
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-6 text-center" data-testid="game-question">
      <div className="flex flex-wrap items-center justify-center gap-3 text-lg font-bold">
        <span className="rounded-full bg-white/15 px-4 py-1">{q.category}</span>
        <span className="rounded-full bg-sun px-4 py-1 text-deep">{label ?? q.points}</span>
      </div>
      <p className={cn("font-display text-4xl font-extrabold leading-tight sm:text-5xl lg:text-6xl", delayText ? "g-text-in" : "g-pop")} data-testid="game-q-text">{q.text}</p>
      <Timer seconds={seconds} />
      {revealed ? (
        <div className="relative">
          <div className="g-glow pointer-events-none absolute -inset-4 rounded-[2.5rem] bg-mint blur-2xl" aria-hidden />
          <p className="g-rise relative rounded-3xl bg-mint px-8 py-4 font-display text-4xl font-extrabold text-deep lg:text-5xl" data-testid="game-answer">{q.answer}</p>
        </div>
      ) : (
        <button type="button" onClick={onReveal} className="inline-flex items-center gap-2 rounded-2xl bg-white/15 px-6 py-3 text-xl font-bold hover:bg-white/25" data-testid="game-reveal"><Eye className="h-6 w-6" aria-hidden />{t("play.reveal")} <kbd className="rounded bg-white/20 px-2 text-sm">Space</kbd></button>
      )}
      {children}
    </div>
  );
}

/** Buttons "team N" (key N): used to give the points. */
export function TeamButtons({ teams, onPick, label, testid = "game-team-btn" }: { teams: PlayTeam[]; onPick: (i: number) => void; label?: (t: PlayTeam, i: number) => ReactNode; testid?: string }) {
  return (
    <div className="flex flex-wrap items-stretch justify-center gap-3">
      {teams.slice(0, 9).map((tm, i) => (
        <button key={tm.id} type="button" onClick={() => onPick(i)} data-testid={`${testid}-${i}`} style={{ backgroundColor: tm.color }}
          className="min-w-32 rounded-2xl px-5 py-3 text-lg font-extrabold text-white shadow-lg transition-transform hover:scale-105 active:scale-95 motion-reduce:transition-none">
          <kbd className="mr-2 rounded bg-black/25 px-2 text-sm">{i + 1}</kbd>{label ? label(tm, i) : tm.name}
        </button>
      ))}
    </div>
  );
}

/** One team's score: counts up to the new value and pulses once when it grew. `data-score-id` lets the flying "+300" find it. */
function ScoreTile({ team, value }: { team: PlayTeam; value: number }) {
  const { shown, pulsing } = useCountUp(value);
  return (
    <div className={cn("min-w-32 rounded-2xl px-4 py-2 text-center text-white", pulsing && "g-pulse")} style={{ backgroundColor: team.color }} data-score-id={team.id}>
      <div className="truncate text-sm font-bold opacity-90">{team.name}</div>
      <div className="font-display text-3xl font-extrabold tabular-nums" data-testid={`game-score-${team.id}`} data-value={value}>{shown}</div>
    </div>
  );
}

/** The score of every team along the bottom of the screen. */
export function ScoreBar({ teams, scores }: { teams: PlayTeam[]; scores: Record<string, number> }) {
  return (
    <div className="flex flex-wrap justify-center gap-3" data-testid="game-scores">
      {teams.map((tm) => <ScoreTile key={tm.id} team={tm} value={scores[tm.id] ?? 0} />)}
    </div>
  );
}
