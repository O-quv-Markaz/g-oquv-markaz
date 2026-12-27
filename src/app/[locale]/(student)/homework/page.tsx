import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { StudentHomeworkList } from "@/components/homework/StudentHomeworkList";
import { studentAssignments } from "@/lib/homework-db";
import { getNow } from "@/lib/now";
import { requireUser } from "@/lib/session";

export default async function HomeworkPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const now = getNow();
  const [t, rows] = await Promise.all([getTranslations("hw.student"), studentAssignments(user, now)]);
  const items = rows.map((r) => ({ id: r.id, title: r.title, groupName: r.groupName, dueAt: r.dueAt?.toISOString() ?? null, maxScore: r.maxScore, status: r.status, score: r.score, isLate: r.isLate, files: r.files }));
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <StudentHomeworkList items={items} now={now.toISOString()} />
    </div>
  );
}
