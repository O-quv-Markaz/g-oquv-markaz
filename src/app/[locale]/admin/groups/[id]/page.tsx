import { getNow } from "@/lib/now";
import { ArrowLeft, CalendarDays, Coins, DoorOpen, UserRound } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { requireCan } from "@/components/admin/guard";
import { EmptyState, LevelBadge, Section, StatusBadge } from "@/components/admin/common";
import { GroupHeaderActions } from "@/components/admin/GroupHeaderActions";
import { GroupStudents } from "@/components/admin/GroupStudents";
import { Tabs } from "@/components/admin/Tabs";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { WeeklyTimetable } from "@/components/schedule/WeeklyTimetable";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { Link } from "@/i18n/navigation";
import { db } from "@/lib/db";
import { formatUzs } from "@/lib/format";
import { GroupLearning } from "@/components/learning/GroupLearning";
import { groupLearning } from "@/lib/learn-views";
import { GroupPaymentsTab } from "@/components/billing/GroupPaymentsTab";
import { getTeachersCanRecord } from "@/lib/billing-db";
import { getGroupPayments } from "@/lib/billing-views";
import { can } from "@/lib/permissions";
import { getGroup, groupMembers, groupPermissionFacts } from "@/lib/queries";
import { AttendanceSheet } from "@/components/attendance/AttendanceSheet";
import { getSheet, isMonth } from "@/lib/attendance-views";
import { localDateKey } from "@/lib/schedule";
import { attendanceWindowPreview } from "@/lib/schedule";
import { requireUser } from "@/lib/session";
import { formatDay, weekdayName } from "@/lib/weekday";

export default async function GroupDetail({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ tab?: string; month?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const { tab: rawTab, month: rawMonth } = await searchParams;
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const facts = await groupPermissionFacts(id);
  if (!facts) notFound();
  requireCan(user, "group:read", locale, { teacherId: facts.teacherId });
  const g = await getGroup(id);
  if (!g) notFound();

  const t = await getTranslations("admin.groupDetail");
  const lt = await getTranslations("lrn.grp");
  const tf = await getTranslations("admin.groupForm");
  const tab = ["students", "schedule", "settings", "activity", "attendance", "payments", "learning"].includes(rawTab ?? "") ? rawTab! : "students";
  const base = `/admin/groups/${id}`;
  const archived = g.status === "ARCHIVED";
  const isAdmin = user.role === "ADMIN";

  const members = tab === "students" ? await groupMembers(id) : [];
  const targets = tab === "students" && !archived
    ? (await db.group.findMany({
        where: { status: { not: "ARCHIVED" }, id: { not: id }, ...(isAdmin ? {} : { teacherId: user.id }) },
        orderBy: { name: "asc" }, select: { id: true, name: true, level: true, capacity: true, _count: { select: { enrollments: { where: { status: "ACTIVE" } } } } },
      })).map((x) => ({ id: x.id, name: x.name, level: x.level, full: x._count.enrollments >= x.capacity }))
    : [];
  const nowD = getNow();
  const sheet = tab === "attendance" ? await getSheet(id, isMonth(rawMonth) ? rawMonth : localDateKey(nowD).slice(0, 7), nowD) : null;
  const payments = tab === "payments" && can(user, "billing:readGroup", { teacherId: facts.teacherId }) ? await getGroupPayments(id, nowD) : null;
  const learning = tab === "learning" && can(user, "learning:progress", { teacherId: facts.teacherId }) ? await groupLearning(id) : null;
  const canRecordHere = isAdmin || (await getTeachersCanRecord());
  const first = g.schedule[0];
  const preview = first ? attendanceWindowPreview(first.startTime, first.endTime, g) : null;

  return (
    <div className="space-y-5">
      <Link href="/admin/groups" className="inline-flex items-center gap-2 font-display font-semibold text-primary"><ArrowLeft className="h-4 w-4" />{t("back")}</Link>
      {archived && <p className="rounded-2xl bg-line px-4 py-3 font-semibold">{t("archivedBanner")}</p>}
      <div className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><h1 className="text-3xl font-bold" data-testid="group-title">{g.name}</h1><LevelBadge level={g.level} /><StatusBadge status={g.status} /></div>
            {g.description && <p className="mt-2 max-w-2xl text-muted">{g.description}</p>}
          </div>
          {!archived && <GroupHeaderActions groupId={id} activeCount={g.activeCount} />}
        </div>
        <dl className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            [UserRound, t("teacher"), g.teacher ? (isAdmin ? <Link key="t" href={`/admin/teachers/${g.teacher.id}`} className="flex items-center gap-2 hover:text-primary"><UserAvatar name={g.teacher.fullName} url={g.teacher.avatarUrl} size={24} />{g.teacher.fullName}</Link> : g.teacher.fullName) : "—"],
            [DoorOpen, t("room"), g.room ?? "—"],
            [Coins, t("fee"), t("perMonth", { fee: formatUzs(g.monthlyFee) })],
            [CalendarDays, t("period"), `${t("from", { date: formatDay(locale, g.startDate) })}${g.endDate ? ` ${t("until", { date: formatDay(locale, g.endDate) })}` : ` · ${t("openEnded")}`}`],
          ].map(([Icon, label, value], i) => {
            const I = Icon as typeof UserRound;
            return <div key={i} className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><I className="h-5 w-5" /></span><div className="min-w-0"><dt className="text-sm text-muted">{label as string}</dt><dd className="font-semibold">{value as React.ReactNode}</dd></div></div>;
          })}
        </dl>
      </div>

      <Tabs base={base} current={tab} items={[
        { key: "students", label: t("tabs.students") }, { key: "schedule", label: t("tabs.schedule") }, { key: "settings", label: t("tabs.settings") },
        { key: "activity", label: t("tabs.activity"), soon: <ComingSoon /> }, { key: "attendance", label: t("tabs.attendance") }, { key: "payments", label: t("tabs.payments") }, { key: "learning", label: lt("title") },
      ]} />

      {tab === "students" && <GroupStudents groupId={id} members={members} capacity={g.capacity} targets={targets} archived={archived} />}
      {tab === "schedule" && (
        <div className="space-y-5">
          {g.schedule.length === 0 ? <EmptyState compact title={t("scheduleEmpty")} /> : (
            <>
              <WeeklyTimetable linkGroups={false} nowIso={getNow().toISOString()} groups={[{ id: g.id, name: g.name, level: g.level, room: g.room, status: g.status, schedule: g.schedule }]} />
              <Section><ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{g.schedule.map((s) => <li key={s.id} className="rounded-2xl bg-surface-2 px-4 py-3 font-semibold ring-1 ring-line">{weekdayName(locale, s.weekday, "long")} · {s.startTime}–{s.endTime}</li>)}</ul></Section>
            </>
          )}
        </div>
      )}
      {tab === "settings" && (
        <Section title={t("settingsTitle")}>
          <dl className="grid gap-3 sm:grid-cols-2">
            {([["inOpens", g.checkInOpensMinutesBefore], ["inCloses", g.checkInClosesMinutesAfter], ["outOpens", g.checkOutOpensMinutesBefore], ["outCloses", g.checkOutClosesMinutesAfter]] as const).map(([k, val]) => (
              <div key={k} className="rounded-2xl bg-surface-2 px-4 py-3 ring-1 ring-line"><dt className="text-sm text-muted">{tf(k)}</dt><dd className="font-display text-2xl font-bold">{val}</dd></div>
            ))}
          </dl>
          <p className="mt-4 rounded-2xl bg-surface-2 px-4 py-3 ring-1 ring-line" data-testid="policy-text"><span className="font-display font-semibold">{t("policyLabel")}: </span>{t(g.checkOutPolicy === "FLAG_ONLY" ? "policyFlag" : "policyRequired")}</p>
          {preview && first && <p className="mt-4 rounded-2xl bg-primary/10 px-4 py-3 text-sm font-semibold text-primary">{tf("preview", { start: first.startTime, end: first.endTime, inOpens: preview.checkInOpens, inCloses: preview.checkInCloses, outOpens: preview.checkOutOpens, outCloses: preview.checkOutCloses })}</p>}
        </Section>
      )}
      {tab === "activity" && <EmptyState title={t("activityTitle")} text={t("activityText")} action={<ComingSoon />} />}
      {tab === "attendance" && (sheet ? <AttendanceSheet sheet={sheet} baseHref={`${base}?tab=attendance`} isAdmin={isAdmin} /> : <EmptyState title={t("tabs.attendance")} text={t("soonAttendance")} />)}
      {tab === "learning" && learning && <GroupLearning data={learning} locale={locale} />}
      {tab === "payments" && payments && <GroupPaymentsTab data={payments} canRecord={canRecordHere} today={localDateKey(nowD)} />}
    </div>
  );
}
