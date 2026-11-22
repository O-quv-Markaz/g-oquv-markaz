"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, Loader2, RotateCcw, Swords, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { acceptChallengeAction, createChallengeAction, declineChallengeAction, duelAnswerAction, duelResultAction, duelStateAction } from "@/app/actions/duel";
import { Mascot } from "@/components/brand/Mascot";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { Link, useRouter } from "@/i18n/navigation";
import type { PlayerQuestion } from "@/lib/duel-core";
import { emitXp } from "@/lib/xp-client";
import { cn } from "@/lib/utils";

type Person = { id: string; name: string; avatarUrl: string | null };
export interface DuelMeta { id: string; status: string; challengerIsMe: boolean; me: Person; opponent: Person; myRun: { status: string; score: number } | null }
interface Completed { completed: true; outcome: "win" | "draw" | "loss"; you: { score: number; totalMs: number; xp: number }; them: { score: number; totalMs: number }; questions: { prompt: string; options: { key: string; text: string }[]; correctKey: string; myKey: string | null; myOk: boolean; theirKey: string | null; theirOk: boolean }[] }
type Phase = "intro" | "countdown" | "question" | "feedback" | "waiting" | "result" | "closed" | "lobby";
const LIMIT = 15_000;

export function DuelArena({ meta, initial }: { meta: DuelMeta; initial: Completed | null }) {
  const t = useTranslations("duel");
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>(initial ? "result" : meta.status !== "PENDING" ? "closed" : meta.myRun ? (meta.myRun.status === "FINISHED" ? "waiting" : "intro") : "lobby");
  const [result, setResult] = useState<Completed | null>(initial);
  const [q, setQ] = useState<PlayerQuestion | null>(null);
  const [total, setTotal] = useState(10);
  const [count, setCount] = useState(3);
  const [left, setLeft] = useState(LIMIT);
  const [picked, setPicked] = useState<string | null>(null);
  const [fb, setFb] = useState<boolean | null>(null);
  const [score, setScore] = useState(meta.myRun?.score ?? 0);
  const [busy, setBusy] = useState(false);
  const endAt = useRef(0);
  const answering = useRef(false);

  const loadResult = useCallback(async () => {
    const r = await duelResultAction(meta.id);
    if (r && r.completed) { setResult(r as unknown as Completed); setPhase("result"); return true; }
    return false;
  }, [meta.id]);

  const fetchQuestion = useCallback(async () => {
    const r = await duelStateAction(meta.id);
    if (!r.ok) { toast.error(t(`err_${r.code}` as never)); return; }
    const s = r.state;
    if (s.phase === "play") { setQ(s.question); setTotal(s.total); setPicked(null); setFb(null); endAt.current = Date.now() + s.remainingMs; setLeft(s.remainingMs); answering.current = false; setPhase("question"); }
    else if (s.phase === "waiting") { if (!(await loadResult())) setPhase("waiting"); }
    else if (s.phase === "closed") setPhase("closed");
  }, [meta.id, loadResult, t]);

  // 3-2-1 countdown, then the first question is requested (the server starts its 15 s clock when it serves the question)
  useEffect(() => {
    if (phase !== "countdown") return;
    if (count === 0) { void fetchQuestion(); return; }
    const id = window.setTimeout(() => setCount((c) => c - 1), 800);
    return () => window.clearTimeout(id);
  }, [phase, count, fetchQuestion]);

  const answer = useCallback(async (key: string | null) => {
    if (!q || answering.current) return;
    answering.current = true; setPicked(key);
    const r = await duelAnswerAction({ id: meta.id, index: q.index, key });
    if (!r.ok) { toast.error(t(`err_${r.code}` as never)); answering.current = false; return void fetchQuestion(); }
    setFb(r.correct); if (r.correct) setScore((s) => s + 1);
    setPhase("feedback");
    if (r.finished) { emitXp({ awarded: r.xp, level: r.level, leveledUp: r.leveledUp }); window.setTimeout(async () => { if (!(await loadResult())) setPhase("waiting"); router.refresh(); }, 1100); }
    else window.setTimeout(() => void fetchQuestion(), 900);
  }, [q, meta.id, fetchQuestion, loadResult, router, t]);

  // question timer; at zero the unanswered question is sent as "no answer" (the server enforces the limit on its own clock too)
  useEffect(() => {
    if (phase !== "question") return;
    const id = window.setInterval(() => { const rest = Math.max(0, endAt.current - Date.now()); setLeft(rest); if (rest === 0) void answer(null); }, 100);
    return () => window.clearInterval(id);
  }, [phase, answer]);

  useEffect(() => {
    if (phase !== "question" || !q) return;
    const h = (e: KeyboardEvent) => { const k = Number(e.key); if (Number.isInteger(k) && k >= 1 && k <= q.options.length) void answer(q.options[k - 1]!.key); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [phase, q, answer]);

  // waiting for the opponent: look again every 15 s while the tab is visible
  useEffect(() => {
    if (phase !== "waiting") return;
    const id = window.setInterval(() => { if (document.visibilityState === "visible") void loadResult(); }, 15_000);
    return () => window.clearInterval(id);
  }, [phase, loadResult]);
  useEffect(() => {
    if (phase === "result" && result?.outcome === "win") void import("canvas-confetti").then(({ default: c }) => c({ particleCount: 140, spread: 90, origin: { y: 0.55 }, colors: ["#F04770", "#FFD167", "#06D7A0", "#108AB1"], disableForReducedMotion: true }));
  }, [phase, result]);

  async function lobby(kind: "accept" | "decline") {
    setBusy(true);
    const r = await (kind === "accept" ? acceptChallengeAction(meta.id) : declineChallengeAction(meta.id));
    setBusy(false);
    if (!r.ok) return void toast.error(t(`err_${r.code}` as never));
    if (kind === "accept") { setCount(3); setPhase("countdown"); } else router.push("/challenges?tab=duels" as never);
  }
  async function rematch() {
    setBusy(true);
    const r = await createChallengeAction({ opponentId: meta.opponent.id });
    setBusy(false);
    if (!r.ok) return void toast.error(t(`err_${r.code}` as never));
    router.push(`/challenges/duel/${r.id}` as never);
    router.refresh();
  }

  const fighter = (p: Person, mine: boolean, extra?: React.ReactNode) => (
    <motion.div initial={{ x: mine ? -60 : 60, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 200, damping: 18 }} className="flex min-w-0 flex-col items-center gap-1 text-center">
      <div className={cn("rounded-full p-1 ring-4", mine ? "ring-primary" : "ring-pink")} style={{ transform: mine ? undefined : "scaleX(-1)" }}><span className={mine ? "" : "block [transform:scaleX(-1)]"}><UserAvatar name={p.name} url={p.avatarUrl} size={72} /></span></div>
      <p className="max-w-[8rem] truncate font-display font-semibold">{mine ? t("you") : p.name}</p>{extra}
    </motion.div>
  );
  const arena = (extra?: { me?: React.ReactNode; them?: React.ReactNode }) => (
    <div className="flex items-center justify-center gap-4 sm:gap-10" data-testid="arena-fighters">{fighter(meta.me, true, extra?.me)}<motion.span animate={{ scale: [1, 1.15, 1] }} transition={{ repeat: Infinity, duration: 1.6 }} className="grid h-14 w-14 place-items-center rounded-full bg-gradient-to-b from-[#ffd167] to-[#f5b73b] font-display text-xl font-bold text-[#5c3d00] shadow-clay"><Swords className="h-6 w-6" /></motion.span>{fighter(meta.opponent, false, extra?.them)}</div>
  );
  const R = 26, C = 2 * Math.PI * R;

  return (
    <div className="mx-auto max-w-xl space-y-5" data-testid="duel-arena" data-phase={phase}>
      {phase !== "result" && arena()}
      {phase === "lobby" && (
        <div className="card p-6 text-center" data-testid="duel-lobby"><h2 className="text-2xl font-bold">{t("lobbyTitle", { name: meta.opponent.name })}</h2><p className="mt-1 text-muted">{t("rules")}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3"><button type="button" disabled={busy} onClick={() => void lobby("accept")} data-testid="lobby-accept" className="rounded-2xl bg-primary px-6 py-3 font-display font-semibold text-white shadow-clay">{busy && <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />}{t("accept")}</button><button type="button" disabled={busy} onClick={() => void lobby("decline")} data-testid="lobby-decline" className="rounded-2xl bg-surface-2 px-6 py-3 font-display font-semibold">{t("decline")}</button></div></div>
      )}
      {phase === "intro" && (
        <div className="card p-6 text-center" data-testid="duel-intro"><h2 className="text-2xl font-bold">{t("readyTitle")}</h2><p className="mt-1 text-muted">{t("rules")}</p>
          <button type="button" onClick={() => { setCount(3); setPhase("countdown"); }} data-testid="duel-start" autoFocus className="mt-5 rounded-2xl bg-primary px-8 py-3 font-display text-lg font-semibold text-white shadow-clay">{t("start")}</button></div>
      )}
      {phase === "countdown" && <div className="grid h-56 place-items-center" aria-live="assertive"><AnimatePresence mode="wait"><motion.span key={count} initial={{ scale: 2.2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }} className="font-display text-8xl font-bold text-primary" data-testid="duel-count">{count === 0 ? t("go") : count}</motion.span></AnimatePresence></div>}
      {(phase === "question" || phase === "feedback") && q && (
        <motion.div key={q.index} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="card p-5 sm:p-6" data-testid="duel-question">
          <div className="flex items-center justify-between gap-3"><p className="font-display font-semibold text-muted" data-testid="duel-progress">{t("questionN", { n: q.index + 1, total })}</p><p className="font-display font-bold" data-testid="duel-score">{t("score", { n: score })}</p>
            <div className="relative h-14 w-14 shrink-0" role="timer" aria-label={t("timeLeft")}><svg viewBox="0 0 64 64" className="h-full w-full -rotate-90" aria-hidden><circle cx="32" cy="32" r={R} fill="none" strokeWidth="6" className="stroke-surface-2" /><circle cx="32" cy="32" r={R} fill="none" strokeWidth="6" strokeLinecap="round" className={left < 5000 ? "stroke-pink" : "stroke-primary"} strokeDasharray={C} strokeDashoffset={C * (1 - left / LIMIT)} /></svg><span className="absolute inset-0 grid place-items-center font-display font-bold tabular-nums" data-testid="duel-time">{Math.ceil(left / 1000)}</span></div></div>
          <p className="mt-4 text-center font-display text-3xl font-bold" data-testid="duel-prompt">{q.prompt}</p>
          <div className="mt-5 grid gap-2.5">{q.options.map((o, k) => {
            const chosen = picked === o.key;
            return <button key={o.key} type="button" disabled={phase === "feedback"} onClick={() => void answer(o.key)} data-testid="duel-option" data-state={phase === "feedback" && chosen ? (fb ? "right" : "wrong") : "idle"}
              className={cn("flex items-center gap-3 rounded-2xl px-4 py-3.5 text-left font-display text-lg font-semibold ring-1 transition-colors", phase === "feedback" && chosen ? (fb ? "bg-mint/25 ring-mint" : "bg-pink/15 ring-pink") : "bg-surface-2 ring-line enabled:hover:bg-primary/10")}>
              <kbd className="hidden h-6 w-6 shrink-0 place-items-center rounded bg-surface text-xs text-muted sm:grid">{k + 1}</kbd><span className="flex-1">{o.text}</span>
              {phase === "feedback" && chosen && (fb ? <Check className="h-6 w-6 text-[#058a68]" /> : <X className="h-6 w-6 text-pink" />)}</button>;
          })}</div>
          {phase === "feedback" && fb === false && picked === null && <p className="mt-3 text-center text-sm font-semibold text-pink" role="status">{t("tooSlow")}</p>}
        </motion.div>
      )}
      {phase === "waiting" && (
        <div className="card p-6 text-center" data-testid="duel-waiting"><Mascot size={110} mood="thinking" className="mx-auto" /><h2 className="mt-2 text-2xl font-bold">{t("waitingTitle")}</h2><p className="mt-1 text-muted">{t("waitingText", { name: meta.opponent.name, n: score })}</p>
          <Link href="/challenges?tab=duels" className="mt-5 inline-block rounded-2xl bg-surface-2 px-6 py-3 font-display font-semibold" data-testid="duel-back">{t("backToDuels")}</Link></div>
      )}
      {phase === "closed" && (
        <div className="card p-6 text-center" data-testid="duel-closed"><h2 className="text-2xl font-bold">{t(`status_${meta.status}` as never)}</h2><p className="mt-1 text-muted">{t("closedText")}</p><Link href="/challenges?tab=duels" className="mt-5 inline-block rounded-2xl bg-primary px-6 py-3 font-display font-semibold text-white shadow-clay">{t("backToDuels")}</Link></div>
      )}
      {phase === "result" && result && (
        <div className="space-y-5" data-testid="duel-result" data-outcome={result.outcome}>
          <div className="card p-6 text-center">
            {arena({ me: <span className="font-display text-3xl font-bold" data-testid="result-me">{result.you.score}</span>, them: <span className="font-display text-3xl font-bold" data-testid="result-them">{result.them.score}</span> })}
            <Mascot size={120} mood={result.outcome === "win" ? "celebrate" : result.outcome === "draw" ? "happy" : "thinking"} className="mx-auto mt-4" />
            <h2 className={cn("text-3xl font-bold", result.outcome === "win" ? "text-[#058a68] dark:text-mint" : result.outcome === "loss" ? "text-pink" : "")} data-testid="result-title">{(t as unknown as (k: string, v: object) => string)(`result_${result.outcome}`, { name: meta.opponent.name })}</h2>
            <p className="mt-1 text-muted">{t("times", { you: (result.you.totalMs / 1000).toFixed(1), them: (result.them.totalMs / 1000).toFixed(1) })}</p>
            <p className="mt-2 font-display font-semibold text-[#8a6100] dark:text-sun" data-testid="result-xp">{result.you.xp > 0 ? t("xpEarned", { n: result.you.xp }) : t("noXp")}</p>
            <div className="mt-5 flex flex-wrap justify-center gap-3"><button type="button" disabled={busy} onClick={() => void rematch()} data-testid="rematch" className="flex items-center gap-2 rounded-2xl bg-primary px-6 py-3 font-display font-semibold text-white shadow-clay">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}{t("rematch")}</button><Link href="/challenges?tab=duels" className="rounded-2xl bg-surface-2 px-6 py-3 font-display font-semibold" data-testid="duel-back">{t("backToDuels")}</Link></div>
          </div>
          <h3 className="font-display text-xl font-semibold">{t("comparison")}</h3>
          <ol className="space-y-2" data-testid="result-questions">{result.questions.map((qq, i) => (
            <li key={i} className="card p-4" data-testid="result-q"><p className="font-display font-semibold">{i + 1}. {qq.prompt}</p>
              <ul className="mt-2 space-y-1">{qq.options.map((o) => <li key={o.key} className={cn("flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm", o.key === qq.correctKey ? "bg-mint/20 font-semibold" : "bg-surface-2")}><span className="flex-1">{o.text}</span>{qq.myKey === o.key && <span className="rounded-full bg-primary px-2 text-xs text-white">{t("you")}</span>}{qq.theirKey === o.key && <span className="rounded-full bg-pink px-2 text-xs text-white">{meta.opponent.name}</span>}</li>)}</ul>
              <p className="mt-1 text-xs text-muted">{qq.myOk ? "✓" : "✗"} {t("you")} · {qq.theirOk ? "✓" : "✗"} {meta.opponent.name}</p></li>))}</ol>
        </div>
      )}
    </div>
  );
}
