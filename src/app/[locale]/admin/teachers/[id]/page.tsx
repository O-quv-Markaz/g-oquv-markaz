import { getNow } from "@/lib/now";
import { ArrowLeft, Mail, Phone } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { requireCan } from "@/components/admin/guard";
import { GroupCard } from "@/components/admin/GroupCard";
import { EmptyState, Section, StatusBadge } from "@/components/admin/common";
import { PayConfigSection } from "@/components/accounting/PayConfigSection";
import { PersonActions } from "@/components/admin/PersonActions";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { WeeklyTimetable } from "@/components/schedule/WeeklyTimetable";
import { Link } from "@/i18n/navigation";
import { db } from "@/lib/db";
import { listPayConfigs } from "@/lib/payroll-db";
import { localDateKey } from "@/lib/schedule";
import { can } from "@/lib/permissions";
import { formatUzPhone } from "@/lib/phone";
import { getTeacher, listGroups } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { formatDay } from "@/lib/weekday";

export default async function TeacherDetail({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "teacher:update", locale, { id });
  const teacher = await getTeacher(id);
  if (!teacher) notFound();
  const t = await getTranslations("admin.teachersPage");
  const groups = await listGroups(user, { teacher: id, status: "" });
  const enr = groups.length
    ? await db.enrollment.findMany({
        where: { status: "ACTIVE", groupId: { in: groups.map((g) => g.id) } },
        select: { student: { select: { id: true, fullName: true, avatarUrl: true } } },
      })
    : [];
  const payConfigs = can(user, "payroll:manage") ? await listPayConfigs(user, id) : null; // pay rules: admin only
  const students = [...new Map(enr.map((e) => [e.student.id, e.student])).values()].sort((a, b) => a.fullName.localeCompare(b.fullName));

  return (
    <div className="space-y-5">
      <Link href="/admin/teachers" className="inline-flex items-center gap-2 font-display font-semibold text-primary"><ArrowLeft className="h-4 w-4" />{t("detail.back")}</Link>
      <div className="card flex flex-wrap items-center gap-5 p-5 sm:p-6">
        <UserAvatar name={teacher.fullName} url={teacher.avatarUrl} size={88} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><h1 className="text-3xl font-bold">{teacher.fullName}</h1><StatusBadge status={teacher.status} /></div>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-muted">
            <span className="flex items-center gap-1.5"><Phone className="h-4 w-4" />{formatUzPhone(teacher.phone)}</span>
            {teacher.email && <span className="flex items-center gap-1.5"><Mail className="h-4 w-4" />{teacher.email}</span>}
          </p>
          {teacher.bio && <p className="mt-2 max-w-2xl">{teacher.bio}</p>}
          <p className="mt-2 text-sm text-muted">{t("detail.created")}: {formatDay(locale, teacher.createdAt)} · {t("detail.lastLogin")}: {teacher.lastLoginAt ? formatDay(locale, teacher.lastLoginAt) : "—"}</p>
        </div>
        <PersonActions
          kind="teacher" person={{ id: teacher.id, fullName: teacher.fullName, phone: teacher.phone, status: teacher.status }}
          teacherForm={{ id: teacher.id, fullName: teacher.fullName, phone: teacher.phone, email: teacher.email ?? "", bio: teacher.bio ?? "", avatarUrl: teacher.avatarUrl }}
        />
      </div>

      <Section title={t("detail.groups")}>
        {groups.length === 0 ? <p className="text-muted">{t("detail.noGroups")}</p> : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{groups.map((g) => <GroupCard key={g.id} g={g} />)}</div>}
      </Section>
      {payConfigs && <PayConfigSection teacherId={id} configs={payConfigs.map((c) => ({ id: c.id, effectiveFrom: c.effectiveFrom, fixedAmount: c.fixedAmount, percentBps: c.percentBps, perLessonRate: c.perLessonRate }))} today={localDateKey(getNow())} />}
      <Section title={`${t("detail.students")} (${students.length})`}>
        {students.length === 0 ? <p className="text-muted">{t("detail.noStudents")}</p> : (
          <ul className="flex flex-wrap gap-2">
            {students.map((s) => (
              <li key={s.id}><Link href={`/admin/students/${s.id}`} className="flex items-center gap-2 rounded-full bg-surface-2 py-1 pl-1 pr-3 text-sm font-semibold ring-1 ring-line hover:bg-primary/10"><UserAvatar name={s.fullName} url={s.avatarUrl} size={26} />{s.fullName}</Link></li>
            ))}
          </ul>
        )}
      </Section>
      <Section title={t("detail.schedule")}>
        {groups.length === 0 ? <EmptyState compact title={t("detail.noSchedule")} /> : (
          <WeeklyTimetable nowIso={getNow().toISOString()} groups={groups.map((g) => ({ id: g.id, name: g.name, level: g.level, room: g.room, status: g.status, schedule: g.schedule }))} />
        )}
      </Section>
    </div>
  );
}
