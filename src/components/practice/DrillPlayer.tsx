"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, CheckCircle2, Headphones, Keyboard, Languages, Link2, Timer, Volume2, XCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { answerDrillAction, finishDrillAction, startDrillAction } from "@/app/actions/practice";
import { EmptyState } from "@/components/admin/common";
import { Mascot } from "@/components/brand/Mascot";
import { ClayIcon } from "@/components/ui/ClayIcon";
import { ProgressBar } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import type { ClientQuestion, DrillMode } from "@/lib/practice-core";
import type { DrillSummary } from "@/lib/practice-db";
import { emitXp } from "@/lib/xp-client";
import { cn } from "@/lib/utils";
import { useSpeech } from "./speech";

const MODES: { mode: DrillMode; Icon: typeof Languages }[] = [
  { mode: "translation", Icon: Languages }, { mode: "english", Icon: Languages }, { mode: "type", Icon: Keyboard }, { mode: "listening", Icon: Headphones }, { mode: "match", Icon: Link2 },
];
type Feedback = { correct: boolean; almost: boolean; correctText: string; example: string };

export function DrillPlayer({ enoughWords }: { enoughWords: boolean }) {
  const t = useTranslations("practice.drill");
  const [phase, setPhase] = useState<"choose" | "play" | "done">("choose");
  const [mode, setMode] = useState<DrillMode>("translation");
  const [sid, setSid] = useState("");
  const [qs, setQs] = useState<ClientQuestion[]>([]);
  const [i, setI] = useState(0);
  const [fb, setFb] = useState<Feedback | null>(null);
  const [typed, setTyped] = useState("");
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);
  const [right, setRight] = useState(0);
  const [summary, setSummary] = useState<DrillSummary | null>(null);
  const { supported, speak } = useSpeech();

  async function start(m: DrillMode) {
    setBusy(true);
    const r = await startDrillAction(m);
    setBusy(false);
    if (!r.ok) return void toast.error(t(r.code === "notEnoughWords" ? "notEnough" : r.code === "rateLimited" ? "slowDown" : "startError"));
    setMode(m); setSid(r.sessionId); setQs(r.questions); setI(0); setFb(null); setTyped(""); setRight(0); setSummary(null); setPhase("play");
  }
  async function finish() {
    setBusy(true);
    const r = await finishDrillAction(sid);
    setBusy(false);
    if (!r.ok) return void toast.error(t("finishError"));
    setSummary(r); setPhase("done");
    emitXp({ awarded: r.xp, level: r.level, leveledUp: r.leveledUp });
  }
  async function answer(index: number, value: string): Promise<Feedback | null> {
    if (busy) return null;
    setBusy(true);
    const r = await answerDrillAction({ sessionId: sid, index, answer: value });
    setBusy(false);
    if (!r.ok) { toast.error(t(r.code === "rateLimited" ? "slowDown" : "answerError")); return null; }
    if (r.correct) setRight((n) => n + 1);
    return r;
  }
  const next = () => { if (i + 1 >= qs.length) void finish(); else { setI(i + 1); setFb(null); setTyped(""); setPicked(""); } };

  if (phase === "choose") {
    if (!enoughWords) return <EmptyState title={t("emptyTitle")} text={t("emptyText")} action={<Link href="/learn" className="rounded-2xl bg-primary px-5 py-3 font-display font-semibold text-white shadow-clay">{t("goLearn")}</Link>} />;
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="drill-modes">
        {MODES.map(({ mode: m, Icon }) => (
          <button key={m} type="button" disabled={busy} onClick={() => void start(m)} data-testid={`mode-${m}`} className="card flex items-start gap-4 p-5 text-left transition-shadow hover:shadow-lift">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary"><Icon className="h-6 w-6" /></span>
            <span><span className="block font-display text-lg font-semibold">{t(`mode_${m}`)}</span><span className="text-sm text-muted">{t(`mode_${m}_text`)}</span></span>
          </button>
        ))}
      </div>
    );
  }
  if (phase === "done" && summary) {
    return (
      <div className="card mx-auto max-w-lg p-8 text-center" data-testid="drill-summary">
        <Mascot size={140} mood={summary.accuracy >= 70 ? "celebrate" : "thinking"} className="mx-auto" />
        <h2 className="mt-2 text-2xl font-bold">{summary.accuracy >= 70 ? t("doneGood") : t("doneTry")}</h2>
        <p className="mt-1 text-3xl font-bold" data-testid="drill-accuracy">{summary.accuracy}%</p>
        <p className="text-muted">{t("score", { c: summary.correct, n: summary.total })}</p>
        <p className="mt-3 font-display font-semibold text-[#8a6100] dark:text-sun" data-testid="drill-xp">{summary.xp > 0 ? t("xpEarned", { n: summary.xp }) : summary.qualifies ? t("xpLimit") : t("xpNeed")}</p>
        {summary.mistakes.length > 0 && (
          <div className="mt-5 text-left" data-testid="drill-mistakes"><h3 className="mb-2 font-display font-semibold">{t("mistakes")}</h3><p className="mb-2 text-sm text-muted">{t("mistakesNote")}</p>
            <ul className="space-y-2">{summary.mistakes.map((m, k) => <li key={k} className="rounded-2xl bg-surface-2 px-4 py-2"><span className="font-display font-semibold">{m.word}</span> <span className="text-muted">→ {m.correctText}</span>{m.given && <span className="block text-sm text-pink">{t("yourAnswer")}: {m.given}</span>}</li>)}</ul></div>
        )}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => setPhase("choose")} className="rounded-2xl bg-primary px-5 py-3 font-display font-semibold text-white shadow-clay">{t("again")}</button>
          <Link href="/practice" className="rounded-2xl bg-surface-2 px-5 py-3 font-display font-semibold">{t("backToHub")}</Link>
        </div>
      </div>
    );
  }
  const q = qs[i];
  if (!q) return null;
  return (
    <div className="mx-auto max-w-xl space-y-4" data-testid="drill-session">
      <div className="flex items-center gap-3">
        <ProgressBar value={Math.round((i / qs.length) * 100)} className="h-3 flex-1" />
        <span className="font-display font-semibold" data-testid="drill-count">{mode === "match" ? `${right}/${qs.length}` : `${i + 1}/${qs.length}`}</span>
      </div>
      {mode === "match" ? <MatchBoard questions={qs} answer={answer} onDone={() => void finish()} /> : (
        <motion.div key={i} initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} className="card p-6">
          <Prompt q={q} speak={supported ? speak : undefined} />
          {q.typed ? (
            <form className="mt-5 flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (fb || !typed.trim()) return; setFb(await answer(i, typed)); }}>
              <input value={typed} onChange={(e) => setTyped(e.target.value)} disabled={!!fb} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} aria-label={t("typeHere")} placeholder={t("typeHere")} data-testid="drill-input"
                className="min-w-0 flex-1 rounded-2xl bg-surface-2 px-4 py-3 text-lg outline-none ring-1 ring-line focus:ring-4 focus:ring-primary/30" />
              <button type="submit" disabled={!!fb || busy || !typed.trim()} className="rounded-2xl bg-primary px-5 font-display font-semibold text-white shadow-clay disabled:opacity-50" data-testid="drill-check">{t("check")}</button>
            </form>
          ) : (
            <div className="mt-5 grid gap-3">
              {q.options.map((o) => (
                <button key={o.key} type="button" disabled={!!fb || busy} data-testid="drill-option" onClick={async () => { const r = await answer(i, o.key); if (r) { setFb(r); setPicked(o.text); } }}
                  className={cn("rounded-2xl px-4 py-3 text-left font-display text-lg font-semibold ring-1 transition-colors", fb && o.text === fb.correctText ? "bg-mint/25 ring-mint" : fb && o.text === picked && !fb.correct ? "bg-pink/15 ring-pink" : "bg-surface-2 ring-line enabled:hover:bg-primary/10")}>{o.text}</button>
              ))}
            </div>
          )}
          <AnimatePresence>
            {fb && (
              <motion.div initial={{ opacity: 0, y: 10, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} data-testid="drill-feedback" data-correct={fb.correct}
                className={cn("mt-5 rounded-2xl p-4", fb.correct ? "bg-mint/20" : "bg-pink/10")}>
                <p className={cn("flex items-center gap-2 font-display text-lg font-bold", fb.correct ? "text-[#058a68] dark:text-mint" : "text-pink")}>
                  {fb.correct ? <CheckCircle2 className="h-6 w-6" /> : <XCircle className="h-6 w-6" />}{fb.correct ? (fb.almost ? t("almost") : t("correct")) : t("wrong")}</p>
                {(!fb.correct || fb.almost) && <p className="mt-1">{t("answerWas")}: <b>{fb.correctText}</b></p>}
                {fb.example && <p className="mt-1 text-sm italic text-muted">“{fb.example}”</p>}
                <button type="button" autoFocus onClick={next} data-testid="drill-next" className="mt-3 flex items-center gap-2 rounded-2xl bg-primary px-5 py-2.5 font-display font-semibold text-white shadow-clay">{i + 1 >= qs.length ? t("finish") : t("next")}<ArrowRight className="h-4 w-4" /></button>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </div>
  );
}

function Prompt({ q, speak }: { q: ClientQuestion; speak?: (s: string) => void }) {
  const t = useTranslations("practice.drill");
  const heading = q.mode === "translation" ? t("qTranslation") : q.mode === "english" ? t("qEnglish") : q.mode === "type" ? t("qType") : t("qListening");
  useEffect(() => { if (q.mode === "listening" && q.speak && speak) speak(q.speak); }, [q.index]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="text-center"><p className="text-sm font-semibold uppercase tracking-wide text-muted">{heading}</p>
      {q.mode === "listening" ? (
        speak ? <button type="button" onClick={() => speak(q.speak ?? "")} className="mx-auto mt-3 grid h-20 w-20 place-items-center rounded-full bg-primary text-white shadow-clay" aria-label={t("play")} data-testid="drill-play"><Volume2 className="h-9 w-9" /></button>
          : <p className="mt-3 text-muted">{t("noSpeech")}</p>
      ) : <p className="mt-2 font-display text-4xl font-bold" data-testid="drill-prompt">{q.prompt}</p>}
    </div>
  );
}

function MatchBoard({ questions, answer, onDone }: { questions: ClientQuestion[]; answer: (i: number, v: string) => Promise<Feedback | null>; onDone: () => void }) {
  const t = useTranslations("practice.drill");
  const rounds = [...new Set(questions.map((q) => q.round))];
  const [round, setRound] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const [resolved, setResolved] = useState<Record<number, { ok: boolean; text: string }>>({});
  const [flash, setFlash] = useState<string | null>(null);
  const [secs, setSecs] = useState(0);
  const start = useRef(Date.now());
  const done = useRef(false);
  useEffect(() => { const id = window.setInterval(() => setSecs(Math.floor((Date.now() - start.current) / 1000)), 500); return () => window.clearInterval(id); }, []);
  const inRound = questions.filter((q) => q.round === rounds[round]);
  const options = inRound[0]?.options ?? [];
  const solvedTexts = new Set(Object.values(resolved).map((r) => r.text));

  useEffect(() => {
    if (inRound.length && inRound.every((q) => resolved[q.index]) && !done.current) {
      const id = window.setTimeout(() => { if (round + 1 < rounds.length) { setRound(round + 1); setPick(null); } else { done.current = true; onDone(); } }, 700);
      return () => window.clearTimeout(id);
    }
  }, [resolved]); // eslint-disable-line react-hooks/exhaustive-deps

  async function tapOption(key: string, text: string) {
    if (pick === null || solvedTexts.has(text)) return;
    const idx = pick; setPick(null);
    const r = await answer(idx, key);
    if (!r) return;
    setResolved((s) => ({ ...s, [idx]: { ok: r.correct, text: r.correctText } }));
    if (!r.correct) { setFlash(key); window.setTimeout(() => setFlash(null), 500); }
  }
  return (
    <div className="card p-5" data-testid="match-board">
      <p className="mb-3 flex items-center justify-between text-sm text-muted"><span>{t("matchHint")}</span><span className="flex items-center gap-1 font-display font-semibold" data-testid="match-timer"><Timer className="h-4 w-4" />{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</span></p>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">{inRound.map((q) => { const r = resolved[q.index]; return (
          <button key={q.index} type="button" disabled={!!r} onClick={() => setPick(q.index)} data-testid="match-left" aria-pressed={pick === q.index}
            className={cn("w-full rounded-2xl px-3 py-3 font-display font-semibold ring-1 transition-colors", r ? (r.ok ? "bg-mint/25 ring-mint" : "bg-pink/15 ring-pink") : pick === q.index ? "bg-primary text-white ring-primary" : "bg-surface-2 ring-line hover:bg-primary/10")}>{q.prompt}</button>); })}</div>
        <div className="space-y-2">{options.map((o) => { const used = solvedTexts.has(o.text); return (
          <motion.button key={o.key} type="button" disabled={used || pick === null} onClick={() => void tapOption(o.key, o.text)} data-testid="match-right" animate={flash === o.key ? { x: [0, -6, 6, -4, 4, 0] } : {}}
            className={cn("w-full rounded-2xl px-3 py-3 font-display font-semibold ring-1 transition-colors", used ? "bg-mint/25 ring-mint" : flash === o.key ? "bg-pink/15 ring-pink" : "bg-surface-2 ring-line enabled:hover:bg-primary/10")}>{o.text}</motion.button>); })}</div>
      </div>
      <p className="mt-4 flex justify-center"><ClayIcon kind="vocab" size={36} /></p>
    </div>
  );
}
