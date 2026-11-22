"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { grantExtraAttemptAction } from "@/app/actions/quiz";
import { ConfirmDialog, EmptyState } from "@/components/admin/common";
import { ProgressBar } from "@/components/ui/motion";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

interface Attempt { id: string; studentId: string; student: string; no: number; score: number; maxScore: number; percent: number; passed: boolean; status: string; seconds: number | null; submittedAt: string | null }
interface Acc { id: string; n: number; prompt: string; right: number; total: number; percent: number | null }
const fmtTime = (s: number | null) => (s === null ? "–" : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);

export function ResultsView({ quizId, attempts, accuracy, average, passRate, passMark }: { quizId: string; attempts: Attempt[]; accuracy: Acc[]; average: number | null; passRate: number | null; passMark: number }) {
  const t = useTranslations("quiz.res");
  const router = useRouter();
  const [grant, setGrant] = useState<Attempt | null>(null);
  const [, start] = useTransition();
  const stat = (label: string, value: string, id: string) => <div className="card p-5"><p className="font-display text-3xl font-bold" data-testid={id}>{value}</p><p className="text-sm text-muted">{label}</p></div>;
  if (attempts.length === 0) return <EmptyState title={t("empty")} text={t("emptyText")} mood="thinking" />;
  return (
    <div className="space-y-6" data-testid="quiz-results">
      <div className="grid gap-4 sm:grid-cols-3">
        {stat(t("attempts"), String(attempts.length), "res-attempts")}{stat(t("average"), average === null ? "–" : `${average}%`, "res-average")}{stat(t("passRate", { mark: passMark }), passRate === null ? "–" : `${passRate}%`, "res-passrate")}
      </div>
      <section><h2 className="mb-3 text-xl font-semibold">{t("hardest")}</h2>
        <ul className="space-y-2" data-testid="res-accuracy">{accuracy.map((a) => (
          <li key={a.id} className="card flex flex-wrap items-center gap-3 p-3"><span className="w-8 text-center font-display font-bold text-muted">{a.n}</span><span className="min-w-0 flex-1 truncate">{a.prompt}</span>
            <span className="w-full sm:w-48"><ProgressBar value={a.percent ?? 0} className="h-2.5" /></span><span className="w-24 text-right text-sm font-bold">{a.percent === null ? "–" : `${a.percent}%`} <span className="font-normal text-muted">({a.right}/{a.total})</span></span></li>
        ))}</ul></section>
      <section><h2 className="mb-3 text-xl font-semibold">{t("attemptsTitle")}</h2>
        <div className="card overflow-x-auto"><table className="w-full min-w-[640px] text-left" data-testid="res-table">
          <thead><tr className="border-b border-line text-sm text-muted"><th className="p-3">{t("student")}</th><th className="p-3">{t("no")}</th><th className="p-3">{t("score")}</th><th className="p-3">{t("percent")}</th><th className="p-3">{t("result")}</th><th className="p-3">{t("time")}</th><th className="p-3" /></tr></thead>
          <tbody>{attempts.map((a) => (
            <tr key={a.id} className="border-b border-line/60 last:border-0" data-testid="res-row">
              <td className="p-3"><Link href={`/admin/quizzes/${quizId}/attempts/${a.id}` as never} className="font-display font-semibold hover:text-primary" data-testid="res-student">{a.student}</Link></td>
              <td className="p-3">{a.no}{a.status === "EXPIRED" && <span className="ml-1 rounded-full bg-sun/30 px-2 py-0.5 text-xs font-bold">{t("auto")}</span>}</td>
              <td className="p-3">{a.score}/{a.maxScore}</td><td className="p-3 font-bold">{a.percent}%</td>
              <td className="p-3"><span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", a.passed ? "bg-mint/20 text-[#058a68] dark:text-mint" : "bg-pink/15 text-pink")}>{a.passed ? t("passed") : t("failed")}</span></td>
              <td className="p-3">{fmtTime(a.seconds)}</td>
              <td className="p-3 text-right"><button type="button" onClick={() => setGrant(a)} data-testid="grant-attempt" className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-sm font-semibold text-primary hover:bg-primary/10"><Plus className="h-4 w-4" />{t("grant")}</button></td>
            </tr>))}</tbody></table></div></section>
      <ConfirmDialog open={!!grant} onClose={() => setGrant(null)} title={t("grantTitle")} text={t("grantText", { name: grant?.student ?? "" })} confirmLabel={t("grant")}
        onConfirm={async () => { if (!grant) return; const r = await grantExtraAttemptAction(quizId, grant.studentId); if (r.ok) { toast.success(t("granted")); router.refresh(); } else toast.error(t("grantError")); setGrant(null); }} />
    </div>
  );
}
