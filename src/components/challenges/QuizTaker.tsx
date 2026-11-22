"use client";

import { motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, Clock, Loader2, Send, Volume2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { saveAnswerAction, submitAttemptAction } from "@/app/actions/quiz";
import { ConfirmDialog } from "@/components/admin/common";
import { MarkdownView } from "@/components/learning/MarkdownView";
import { ProgressBar } from "@/components/ui/motion";
import { useRouter } from "@/i18n/navigation";
import type { Answer, StudentQuestion } from "@/lib/quiz-core";
import { emitXp } from "@/lib/xp-client";
import { cn } from "@/lib/utils";

export interface TakingView { id: string; title: string; attemptNo: number; timeLimitMinutes: number | null; deadlineAt: string | null; serverNow: number; questions: StudentQuestion[]; answers: Record<string, Answer> }

/** One question at a time, question navigator, timer ring, autosave, resume after reload, submit with confirmation. No correct answers are ever in this component's props. */
export function QuizTaker({ view }: { view: TakingView }) {
  const t = useTranslations("quiz.take");
  const router = useRouter();
  const [i, setI] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Answer>>(view.answers);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveErr, setSaveErr] = useState(false);
  const offset = useRef(view.serverNow - Date.now()); // server clock minus local clock
  const deadline = view.deadlineAt ? new Date(view.deadlineAt).getTime() : null;
  const [left, setLeft] = useState<number | null>(deadline ? Math.max(0, deadline - view.serverNow) : null);
  const answersRef = useRef(answers); answersRef.current = answers;
  const submitting = useRef(false);
  const q = view.questions[i]!;

  const submit = useCallback(async (auto: boolean) => {
    if (submitting.current) return;
    submitting.current = true; setBusy(true);
    const r = await submitAttemptAction({ attemptId: view.id, answers: answersRef.current });
    if (!r.ok) { submitting.current = false; setBusy(false); return void toast.error(t("submitError")); }
    emitXp({ awarded: r.xp, level: r.level, leveledUp: r.leveledUp });
    try { sessionStorage.setItem("quiz-just-done", view.id); } catch { /* private mode */ }
    if (auto || r.expired) toast.info(t("timeUp"));
    router.refresh();
  }, [view.id, router, t]);

  useEffect(() => {
    if (deadline === null) return;
    const tick = () => { const rest = Math.max(0, deadline - (Date.now() + offset.current)); setLeft(rest); if (rest === 0) void submit(true); };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [deadline, submit]);

  async function save(qid: string, a: Answer) {
    setAnswers((s) => ({ ...s, [qid]: a })); setSaveErr(false);
    const r = await saveAnswerAction({ attemptId: view.id, questionId: qid, answer: a ?? null });
    if (!r.ok) { if (r.code === "late" || r.code === "done") router.refresh(); else setSaveErr(true); }
  }
  const answered = (x: StudentQuestion) => { const a = answers[x.id]; return a !== undefined && a !== null && !(Array.isArray(a) && a.length === 0) && a !== ""; };
  const done = view.questions.filter(answered).length;

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input[type=text],textarea")) return;
      if (e.key === "ArrowRight") setI((x) => Math.min(view.questions.length - 1, x + 1));
      else if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1));
      else if (/^[1-9]$/.test(e.key) && q.type !== "FILL_BLANK" && Number(e.key) <= q.options.length) {
        const k = Number(e.key) - 1;
        if (q.multi) { const cur = Array.isArray(answersRef.current[q.id]) ? (answersRef.current[q.id] as number[]) : []; void save(q.id, cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]); }
        else void save(q.id, k);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const total = view.timeLimitMinutes ? view.timeLimitMinutes * 60_000 : 1, R = 22, C = 2 * Math.PI * R;
  const secs = left === null ? 0 : Math.ceil(left / 1000);
  const mine = answers[q.id];
  const urgent = left !== null && left < 60_000;
  const audioSrc = useMemo(() => (q.audioMaterialId ? `/api/materials/${q.audioMaterialId}/file` : null), [q.audioMaterialId]);

  return (
    <div className="mx-auto max-w-2xl space-y-4" data-testid="quiz-taker">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1"><p className="truncate font-display font-semibold">{view.title}</p><ProgressBar value={Math.round((done / view.questions.length) * 100)} className="mt-1 h-2.5" /><p className="mt-1 text-xs text-muted" data-testid="quiz-progress">{t("answeredN", { done, total: view.questions.length })}</p></div>
        {left !== null && (
          <div className={cn("relative h-14 w-14 shrink-0", urgent && "animate-pulse")} role="timer" aria-label={t("timeLeft")} data-testid="quiz-timer">
            <svg viewBox="0 0 56 56" className="h-full w-full -rotate-90" aria-hidden><circle cx="28" cy="28" r={R} fill="none" strokeWidth="5" className="stroke-surface-2" /><circle cx="28" cy="28" r={R} fill="none" strokeWidth="5" strokeLinecap="round" className={urgent ? "stroke-pink" : "stroke-primary"} strokeDasharray={C} strokeDashoffset={C * (1 - left / total)} style={{ transition: "stroke-dashoffset 0.25s linear" }} /></svg>
            <span className="absolute inset-0 grid place-items-center font-display text-[11px] font-bold tabular-nums" data-testid="quiz-time-text">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</span>
          </div>
        )}
      </div>
      <nav className="flex flex-wrap gap-1.5" aria-label={t("navigator")} data-testid="quiz-nav">
        {view.questions.map((x, k) => <button key={x.id} type="button" onClick={() => setI(k)} aria-current={k === i} aria-label={t("goTo", { n: k + 1 })} className={cn("grid h-9 w-9 place-items-center rounded-xl font-display text-sm font-bold ring-1 transition-colors", k === i ? "bg-primary text-white ring-primary" : answered(x) ? "bg-mint/25 ring-mint" : "bg-surface ring-line")}>{k + 1}</button>)}
      </nav>
      <motion.div key={q.id} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} className="card p-5 sm:p-6" data-testid="quiz-question">
        <p className="text-sm font-semibold uppercase tracking-wide text-muted">{t("questionN", { n: i + 1, total: view.questions.length })} · {t("pointsN", { n: q.points })}</p>
        <div className="mt-2 text-lg font-semibold" data-testid="quiz-prompt"><MarkdownView>{q.prompt}</MarkdownView></div>
        {audioSrc && <div className="mt-3 flex items-center gap-3 rounded-2xl bg-surface-2 p-3"><Volume2 className="h-5 w-5 text-primary" aria-hidden /><audio controls controlsList="nodownload" src={audioSrc} className="w-full" data-testid="quiz-audio" /></div>}
        {q.multi && <p className="mt-2 text-sm text-muted">{t("chooseMany")}</p>}
        {q.type === "FILL_BLANK" ? (
          <input type="text" value={typeof mine === "string" ? mine : ""} onChange={(e) => setAnswers((s) => ({ ...s, [q.id]: e.target.value }))} onBlur={(e) => void save(q.id, e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false}
            aria-label={t("typeHere")} placeholder={t("typeHere")} data-testid="quiz-fill" className="mt-4 w-full rounded-2xl bg-surface-2 px-4 py-3 text-lg ring-1 ring-line focus:outline-none focus:ring-4 focus:ring-primary/30" />
        ) : (
          <div className="mt-4 grid gap-2" role={q.multi ? "group" : "radiogroup"}>{q.options.map((o, k) => {
            const on = q.multi ? Array.isArray(mine) && mine.includes(k) : mine === k;
            return <button key={k} type="button" role={q.multi ? "checkbox" : "radio"} aria-checked={on} data-testid="quiz-option" data-on={on}
              onClick={() => void save(q.id, q.multi ? (on ? (mine as number[]).filter((x) => x !== k) : [...(Array.isArray(mine) ? mine : []), k]) : k)}
              className={cn("flex items-center gap-3 rounded-2xl px-4 py-3 text-left font-display font-semibold ring-1 transition-colors", on ? "bg-primary/10 ring-primary" : "bg-surface-2 ring-line hover:bg-primary/5")}>
              <span className={cn("grid h-6 w-6 shrink-0 place-items-center border-2", q.multi ? "rounded-md" : "rounded-full", on ? "border-primary bg-primary text-white" : "border-line")}>{on && <Check className="h-4 w-4" />}</span><span className="flex-1">{o}</span><kbd className="hidden rounded bg-surface px-1.5 text-xs text-muted sm:block">{k + 1}</kbd></button>;
          })}</div>
        )}
        {saveErr && <p className="mt-3 text-sm text-pink" role="alert">{t("saveError")}</p>}
      </motion.div>
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => setI(i - 1)} disabled={i === 0} data-testid="quiz-prev" className="flex items-center gap-2 rounded-2xl bg-surface px-5 py-3 font-display font-semibold shadow-soft disabled:opacity-40"><ArrowLeft className="h-4 w-4" />{t("prev")}</button>
        {i < view.questions.length - 1 ? <button type="button" onClick={() => setI(i + 1)} data-testid="quiz-next" className="flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 font-display font-semibold text-white shadow-clay">{t("next")}<ArrowRight className="h-4 w-4" /></button>
          : <button type="button" onClick={() => setConfirm(true)} disabled={busy} data-testid="quiz-submit" className="flex items-center gap-2 rounded-2xl bg-mint px-5 py-3 font-display font-semibold text-deep shadow-clay">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{t("submit")}</button>}
      </div>
      {i < view.questions.length - 1 && <button type="button" onClick={() => setConfirm(true)} data-testid="quiz-submit-early" className="mx-auto block text-sm font-semibold text-primary">{t("submitEarly")}</button>}
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} title={t("confirmTitle")} text={done < view.questions.length ? t("confirmUnanswered", { n: view.questions.length - done }) : t("confirmText")} confirmLabel={t("submit")} onConfirm={async () => { setConfirm(false); await submit(false); }} />
      {left !== null && <p className="flex items-center justify-center gap-1 text-xs text-muted"><Clock className="h-3 w-3" />{t("serverTime")}</p>}
    </div>
  );
}
