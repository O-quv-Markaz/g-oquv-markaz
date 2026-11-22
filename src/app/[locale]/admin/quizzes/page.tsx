import { setRequestLocale } from "next-intl/server";
import { QuizList } from "@/components/quiz/QuizList";
import { staffQuizzes } from "@/lib/quiz-db";
import { requireUser } from "@/lib/session";

export default async function QuizzesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ q?: string; status?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const sp = await searchParams;
  const status = ["DRAFT", "PUBLISHED", "ARCHIVED"].includes(sp.status ?? "") ? sp.status : undefined;
  return <QuizList rows={await staffQuizzes(user, { q: sp.q, status })} filtered={!!(sp.q || status)} />;
}
