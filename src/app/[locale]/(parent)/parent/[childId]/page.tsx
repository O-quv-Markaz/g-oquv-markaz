import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { StudentAttendanceView } from "@/components/attendance/StudentAttendanceView";
import { AnnouncementCards } from "@/components/announcements/AnnouncementCards";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { ChildNav, isChildTab } from "@/components/parent/ChildNav";
import { AttendanceIssues, Homework, NothingYet, Overview, Payments, Progress } from "@/components/parent/ChildSections";
import { MyGroupCard } from "@/components/schedule/MyGroupCard";
import { NextLessonCard } from "@/components/schedule/NextLessonCard";
import { ReceiptPanel } from "@/components/receipts/ReceiptPanel";
import { WeeklyTimetable } from "@/components/schedule/WeeklyTimetable";
import { getStudentAttendance, isMonth } from "@/lib/attendance-views";
import { loadHolidays } from "@/lib/holiday-db";
import { getNow } from "@/lib/now";
import { childFor, childrenOf } from "@/lib/parent-db";
import { childAnnouncements, childBilling, childHomework, childProgress } from "@/lib/parent-views";
import { myGroupsView } from "@/lib/queries";
import { addDaysToKey, localDateKey } from "@/lib/schedule";
import { requireUser } from "@/lib/session";

/** One child, read-only. Anybody who is not an ACTIVE link of this parent gets the 404 page (same answer for "does not exist"). */
export default async function ChildPage({ params, searchParams }: { params: Promise<{ locale: string; childId: string }>; searchParams: Promise<{ tab?: string; month?: string }> }) {
  const { locale, childId } = await params;
  const sp = await searchParams;
  setRequestLocale(locale);
  const user = await requireUser(["PARENT"]);
  const child = await childFor(user, childId);
  if (!child) notFound();
  const tab = isChildTab(sp.tab) ? sp.tab : "overview";
  const now = getNow();
  const today = localDateKey(now);
  const [t, tn, kids] = await Promise.all([getTranslations("par.child"), getTranslations("par.hw"), childrenOf(user)]);
  const month = isMonth(sp.month) ? sp.month : today.slice(0, 7);
  let body: React.ReactNode;

  if (tab === "overview") {
    const [att, hw, billing] = await Promise.all([getStudentAttendance(childId, today.slice(0, 7), now), childHomework(childId, now), childBilling(childId, now)]);
    body = <Overview att={att} hwTodo={hw.filter((h) => ["TODO", "OVERDUE", "RETURNED"].includes(h.status)).length} hwWaiting={hw.filter((h) => ["SUBMITTED", "LATE"].includes(h.status)).length} billing={billing} locale={locale} />;
  } else if (tab === "schedule") {
    const groups = await myGroupsView(childId);
    const holidays = await loadHolidays(addDaysToKey(today, -7), addDaysToKey(today, 60));
    const lg = groups.map((g) => ({ id: g.id, name: g.name, room: g.room, status: g.status, startDate: g.startDate, endDate: g.endDate, schedule: g.schedule }));
    body = groups.length === 0 ? <NothingYet title={t("noGroup")} /> : (
      <div className="space-y-5">
        <div className="grid gap-5 lg:grid-cols-2">
          <NextLessonCard holidays={holidays} nowIso={now.toISOString()} groups={lg} />
          <div className="space-y-5">{groups.map((g) => <MyGroupCard key={g.id} group={g} />)}</div>
        </div>
        <WeeklyTimetable holidays={holidays} linkGroups={false} showTeacher nowIso={now.toISOString()} groups={groups.map((g) => ({ id: g.id, name: g.name, level: g.level, room: g.room, status: g.status, teacherName: g.teacher?.fullName ?? null, startDate: g.startDate, endDate: g.endDate, schedule: g.schedule }))} />
      </div>
    );
  } else if (tab === "attendance") {
    const att = await getStudentAttendance(childId, month, now);
    body = <div className="space-y-5"><StudentAttendanceView data={att} baseHref={`/parent/${childId}?tab=attendance`} /><AttendanceIssues days={att.days} locale={locale} /></div>;
  } else if (tab === "homework") {
    const rows = await childHomework(childId, now);
    const items = rows.map((r) => ({ id: r.id, title: r.title, groupName: r.groupName, dueAt: r.dueAt?.toISOString() ?? null, maxScore: r.maxScore, status: r.status, score: r.score, isLate: r.isLate, files: r.files }));
    body = items.length === 0 ? <NothingYet title={tn("empty")} /> : <Homework items={items} now={now.toISOString()} childId={childId} />;
  } else if (tab === "progress") {
    body = <Progress p={await childProgress(childId)} />;
  } else if (tab === "payments") {
    body = (
      <div className="space-y-6">
        <Payments billing={await childBilling(childId, now)} locale={locale} />
        <ReceiptPanel viewer={user} students={[{ id: childId, name: child.fullName }]} locale={locale} />
      </div>
    );
  } else {
    const items = await childAnnouncements(childId, now);
    body = items.length === 0 ? <NothingYet title={t("noAnnouncements")} /> : <AnnouncementCards items={items} />;
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5" data-testid="child-page" data-child={childId}>
      <PageHeader title={child.fullName} subtitle={t("readOnly")} actions={<UserAvatar name={child.fullName} url={child.avatarUrl} size={48} />} />
      <ChildNav current={childId} tab={tab} kids={kids} />
      {body}
    </div>
  );
}
