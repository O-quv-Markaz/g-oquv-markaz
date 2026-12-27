"use client";
/* eslint-disable @next/next/no-img-element -- our own private, already-resized WebP served by an authorized route */

import { ArrowRight, Check, Loader2, RotateCcw, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition } from "react";
import { answerAction, restartAction } from "@/app/actions/picture-story";
import { Highlighted } from "@/components/picture/Highlighted";
import { Button } from "@/components/ui/Button";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export interface Current { itemId: string; number: number; sentence: string; marks: { start: number; end: number }[]; question: string; options: { id: string }[] }
interface Feedback { correct: boolean; correctOptionId: string; kind: string; note: string; correctText: string; finished: boolean; score?: number }

/** One sentence at a time: the sentence with its big picture, then the question with four pictures (always in a mixed order). The verdict is instant. */
export function PicturePlayer({ attemptId, total, current }: { attemptId: string; total: number; current: Current }) {
  const t = useTranslations("ps.play");
  const router = useRouter();
  const [phase, setPhase] = useState<"study" | "ask">("study");
  const [moving, startMove] = useTransition();
  const fallback = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(fallback.current), []); // this player is replaced (new key) when the next sentence arrives
  /** Next sentence: ask the server again. If the soft refresh was not applied (seen with the router now and then), reload the page. */
  function next() {
    startMove(() => router.refresh());
    fallback.current = setTimeout(() => window.location.reload(), 3000);
  }
  const [chosen, setChosen] = useState<string | null>(null), [fb, setFb] = useState<Feedback | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string>();

  async function pick(optionId: string) {
    if (busy || fb) return;
    setBusy(true); setChosen(optionId); setError(undefined);
    const r = await answerAction(attemptId, current.itemId, optionId);
    setBusy(false);
    if (r.ok && "feedback" in r) setFb(r.feedback);
    else { setChosen(null); setError(t("error")); }
  }

  return (
    <div className="space-y-4" data-testid="pp-player" data-phase={fb ? "feedback" : phase}>
      <div className="flex items-center justify-between text-sm font-bold text-muted">
        <span data-testid="pp-number">{t("number", { n: current.number, total })}</span>
        <div className="h-2 w-40 overflow-hidden rounded-full bg-line/70" aria-hidden><div className="h-full rounded-full bg-primary" style={{ width: `${((current.number - 1) / total) * 100}%` }} /></div>
      </div>

      {phase === "study" && (
        <section className="card space-y-4 p-4 sm:p-6" data-testid="pp-study">
          <img src={`/api/picture-story/hero/${current.itemId}`} alt="" className="mx-auto aspect-square w-full max-w-md rounded-3xl object-cover shadow-soft" />
          <Highlighted text={current.sentence} marks={current.marks} className="text-center font-display text-xl font-semibold leading-relaxed sm:text-2xl" data-testid="pp-sentence" />
          <div className="flex justify-center"><Button type="button" onClick={() => setPhase("ask")} data-testid="pp-next">{t("toQuestion")}<ArrowRight className="h-5 w-5" /></Button></div>
        </section>
      )}

      {phase === "ask" && (
        <section className="card space-y-4 p-4 sm:p-6" data-testid="pp-ask">
          <Highlighted text={current.sentence} marks={current.marks} className="text-center text-muted" />
          <h2 className="text-center font-display text-xl font-semibold">{current.question}</h2>
          <div className="grid grid-cols-2 gap-3 sm:gap-4" role="group" aria-label={current.question}>
            {current.options.map((o, i) => {
              const right = fb && o.id === fb.correctOptionId, wrong = fb && o.id === chosen && !fb.correct;
              return (
                <button key={o.id} type="button" disabled={!!fb || busy} onClick={() => void pick(o.id)} aria-label={t("option", { n: i + 1 })} data-testid={`pp-opt-${i}`} data-state={right ? "right" : wrong ? "wrong" : "idle"}
                  className={cn("relative overflow-hidden rounded-3xl ring-4 transition-shadow focus-visible:outline-none focus-visible:ring-primary motion-reduce:transition-none", right ? "ring-mint" : wrong ? "ring-pink" : "ring-transparent hover:shadow-lift", fb && !right && !wrong && "opacity-50")}>
                  <img src={`/api/picture-story/image/${o.id}`} alt="" className="aspect-square w-full object-cover" />
                  {busy && chosen === o.id && <span className="absolute inset-0 grid place-items-center bg-black/30"><Loader2 className="h-8 w-8 animate-spin text-white motion-reduce:animate-none" /></span>}
                  {right && <span className="absolute right-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-mint text-deep shadow-clay"><Check className="h-5 w-5" /></span>}
                  {wrong && <span className="absolute right-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-pink text-white shadow-clay"><X className="h-5 w-5" /></span>}
                </button>
              );
            })}
          </div>
          {error && <p role="alert" className="text-center text-sm font-semibold text-pink">{error}</p>}
          <div aria-live="polite" data-testid="pp-feedback">
            {fb && (
              <div className={cn("rounded-2xl p-4 text-center", fb.correct ? "bg-mint/20 text-[#058a68] dark:text-mint" : "bg-pink/10 text-ink")}>
                <p className="font-display text-lg font-bold">{fb.correct ? t("right") : t("wrong")}</p>
                {!fb.correct && <p className="mt-1 text-sm">{t("rightWas")} <span className="font-semibold">{fb.correctText}</span>{" · "}{t("differs", { what: t(`kind.${fb.kind}` as never) })}{fb.note && <> <span className="text-muted">({fb.note})</span></>}</p>}
              </div>
            )}
          </div>
          {fb && <div className="flex justify-center"><Button type="button" loading={moving} onClick={next} data-testid="pp-continue">{fb.finished ? t("seeResult") : t("continue")}<ArrowRight className="h-5 w-5" /></Button></div>}
        </section>
      )}
    </div>
  );
}

export function PictureResult({ exerciseId, score, total, results }: { exerciseId: string; score: number; total: number; results: { itemId: string; sentence: string; correct: boolean }[] }) {
  const t = useTranslations("ps.play");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <section className="card space-y-5 p-5 text-center sm:p-8" data-testid="pp-result">
      <h2 className="font-display text-3xl font-bold">{t("resultTitle")}</h2>
      <p className="font-display text-5xl font-bold text-primary" data-testid="pp-score">{score} / {total}</p>
      <ul className="space-y-2 text-left">
        {results.map((r) => (
          <li key={r.itemId} className="flex items-start gap-3 rounded-2xl bg-surface-2 p-3 ring-1 ring-line">
            <span className={cn("mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-white", r.correct ? "bg-mint text-deep" : "bg-pink")} aria-label={r.correct ? t("right") : t("wrong")}>{r.correct ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}</span>
            <span>{r.sentence}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap justify-center gap-3">
        <Button type="button" loading={busy} onClick={async () => { setBusy(true); await restartAction(exerciseId); setBusy(false); router.refresh(); }} data-testid="pp-again">{!busy && <RotateCcw className="h-5 w-5" />}{t("again")}</Button>
        <Link href="/picture-story" className="inline-flex items-center rounded-2xl bg-surface px-6 py-3 font-display font-semibold shadow-soft hover:shadow-lift">{t("back")}</Link>
      </div>
    </section>
  );
}
