import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { QuizResult } from "@/components/challenges/QuizResult";
import { QuizTaker } from "@/components/challenges/QuizTaker";
import { getNow } from "@/lib/now";
import { attemptView } from "@/lib/quiz-db";
import { requireUser } from "@/lib/session";

export default async function AttemptPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const v = await attemptView(user, id, getNow()); // only the student's own attempt; the deadline is enforced here too
  if (!v) notFound();
  if (v.state === "taking") return <QuizTaker view={{ id: v.id, title: v.title, attemptNo: v.attemptNo, timeLimitMinutes: v.timeLimitMinutes, deadlineAt: v.deadlineAt, serverNow: v.serverNow, questions: v.questions, answers: v.answers }} />;
  return <QuizResult view={{ id: v.id, title: v.title, attemptNo: v.attemptNo, score: v.score, maxScore: v.maxScore, percent: v.percent, passed: v.passed, xpAwarded: v.xpAwarded, passMarkPercent: v.passMarkPercent, showAnswers: v.showAnswers, reveal: v.reveal, review: v.review as never }} />;
}
