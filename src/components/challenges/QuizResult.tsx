"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Mascot } from "@/components/brand/Mascot";
import { AttemptReview, type ReviewRowView } from "@/components/quiz/AttemptReview";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export interface DoneView { id: string; title: string; attemptNo: number; score: number; maxScore: number; percent: number; passed: boolean; xpAwarded: number; passMarkPercent: number; showAnswers: string; reveal: boolean; review: ReviewRowView[] | null }

export function QuizResult({ view }: { view: DoneView }) {
  const t = useTranslations("quiz.take");
  useEffect(() => {
    let just = false;
    try { just = sessionStorage.getItem("quiz-just-done") === view.id; if (just) sessionStorage.removeItem("quiz-just-done"); } catch { /* ignore */ }
    if (just && view.passed) void import("canvas-confetti").then(({ default: c }) => c({ particleCount: 140, spread: 80, origin: { y: 0.6 }, colors: ["#F04770", "#FFD167", "#06D7A0", "#108AB1"], disableForReducedMotion: true }));
  }, [view.id, view.passed]);
  return (
    <div className="mx-auto max-w-2xl space-y-5" data-testid="quiz-result">
      <div className="card p-6 text-center sm:p-8">
        <Mascot size={130} mood={view.passed ? "celebrate" : "thinking"} className="mx-auto" />
        <h2 className={cn("mt-2 text-2xl font-bold", view.passed ? "text-[#058a68] dark:text-mint" : "text-pink")} data-testid="quiz-verdict">{view.passed ? t("passed") : t("failed")}</h2>
        <p className="mt-1 font-display text-5xl font-bold" data-testid="quiz-percent">{view.percent}%</p>
        <p className="text-muted" data-testid="quiz-score">{t("scoreOf", { score: view.score, max: view.maxScore })} · {t("passMark", { n: view.passMarkPercent })}</p>
        {view.xpAwarded > 0 && <p className="mt-2 font-display font-semibold text-[#8a6100] dark:text-sun" data-testid="quiz-xp">{t("xpEarned", { n: view.xpAwarded })}</p>}
        <div className="mt-5"><Link href="/challenges?tab=tests" className="rounded-2xl bg-primary px-5 py-3 font-display font-semibold text-white shadow-clay" data-testid="quiz-back">{t("backToTests")}</Link></div>
      </div>
      {view.reveal && view.review ? <><h3 className="font-display text-xl font-semibold">{t("reviewTitle")}</h3><AttemptReview rows={view.review} /></>
        : <p className="card p-4 text-center text-muted" data-testid="review-hidden">{view.showAnswers === "AFTER_CLOSE" ? t("reviewAfterClose") : t("reviewHidden")}</p>}
    </div>
  );
}
