import { setRequestLocale } from "next-intl/server";
import { StaffHomeworkList } from "@/components/homework/StaffHomeworkList";
import { db } from "@/lib/db";
import { homeworkFormOptions, homeworkStats, staffAssignments } from "@/lib/homework-db";
import { getNow } from "@/lib/now";
import { requireUser } from "@/lib/session";

export default async function AdminHomeworkPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ q?: string; status?: string; groupId?: string; teacherId?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const sp = await searchParams;
  const status = ["DRAFT", "PUBLISHED", "CLOSED"].includes(sp.status ?? "") ? sp.status : undefined;
  const now = getNow();
  const isAdmin = user.role === "ADMIN";
  const [rows, stats, opts, teachers] = await Promise.all([
    staffAssignments(user, { q: sp.q, status, groupId: sp.groupId || undefined, teacherId: sp.teacherId || undefined }),
    homeworkStats(user, now), homeworkFormOptions(user),
    isAdmin ? db.user.findMany({ where: { role: "TEACHER" }, orderBy: { fullName: "asc" }, select: { id: true, fullName: true } }) : Promise.resolve([]),
  ]);
  const items = rows.map((r) => ({ id: r.id, title: r.title, status: r.status, groupId: r.groupId, groupName: r.groupName, teacherName: r.teacherName, dueAt: r.dueAt?.toISOString() ?? null, students: r.students, submitted: r.submitted, toReview: r.toReview, graded: r.graded }));
  return <StaffHomeworkList rows={items} stats={stats} groups={opts.groups} teachers={teachers.map((x) => ({ id: x.id, name: x.fullName }))} filtered={!!(sp.q || status || sp.groupId || sp.teacherId)} isAdmin={isAdmin} />;
}
