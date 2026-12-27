import { ArrowLeft, CalendarDays, MapPin, Phone, ShieldCheck, StickyNote } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { requireCan } from "@/components/admin/guard";
import { EmptyState, LevelBadge, Section, StatusBadge } from "@/components/admin/common";
import { PersonActions } from "@/components/admin/PersonActions";
import { Tabs } from "@/components/admin/Tabs";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { LearningSummary } from "@/components/onboarding/LearningSummary";
import { TelegramSection } from "@/components/telegram/TelegramSection";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { Link } from "@/i18n/navigation";
import { formatUzPhone } from "@/lib/phone";
import { loadAnswers } from "@/lib/onboarding-db";
import { getStudentDetail } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { HomeworkProgressCard } from "@/components/homework/HomeworkProgressCard";
import { homeworkProgressOf } from "@/lib/homework-db";
import { StudentAttendanceView } from "@/components/attendance/StudentAttendanceView";
import { getStudentAttendance, isMonth } from "@/lib/attendance-views";
import { getNow } from "@/lib/now";
import { localDateKey } from "@/lib/schedule";
import { formatDay } from "@/lib/weekday";
import { StudentPaymentsTab } from "@/components/billing/StudentPaymentsTab";
import { getStudentBilling } from "@/lib/billing-views";
import { moneyFacts } from "@/lib/billing-db";
import { can } from "@/lib/permissions";
import { ParentsSection } from "@/components/admin/ParentsSection";
import { parentsOfStudent } from "@/lib/parent-db";

export default async function StudentDetail({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ tab?: string; month?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const { tab: rawTab, month: rawMonth } = await searchParams;
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const s = await getStudentDetail(id);
  if (!s) notFound();
  // Teachers may open a student only if the student belongs (or belonged) to one of their groups.
  requireCan(user, "student:read", locale, { id, groupTeacherIds: s.enrollments.map((e) => e.group.teacherId).filter((x): x is string => !!x) });

  const t = await getTranslations("admin.studentsPage");
  const tab = ["overview", "groups", "attendance", "payments"].includes(rawTab ?? "") ? rawTab! : "overview";
  const answers = tab === "overview" ? await loadAnswers(id) : {};
  const isAdmin = user.role === "ADMIN";
  const nowD = getNow();
  const attendance = tab === "attendance" ? await getStudentAttendance(id, isMonth(rawMonth) ? rawMonth : localDateKey(nowD).slice(0, 7), nowD) : null;
  const hwProgress = tab === "overview" ? await homeworkProgressOf(id) : null;
  const parents = tab === "overview" ? await parentsOfStudent(user, id) : null; // admin: all links; teacher: only if the setting allows; null = hidden
  const money = await moneyFacts(id);
  const canSeeMoney = can(user, "payment:read", money);
  const billing = tab === "payments" && canSeeMoney ? await getStudentBilling(id, nowD) : null;
  const regionLabel = (await getTranslations("regions"))(s.region as never);
  const current = s.enrollments.filter((e) => e.status === "ACTIVE");
  const past = s.enrollments.filter((e) => e.status !== "ACTIVE");
  const base = `/admin/students/${id}`;

  return (
    <div className="space-y-5">
      <Link href="/admin/students" className="inline-flex items-center gap-2 font-display font-semibold text-primary"><ArrowLeft className="h-4 w-4" />{t("back")}</Link>
      <div className="card flex flex-wrap items-center gap-5 p-5 sm:p-6">
        <UserAvatar name={s.fullName} url={s.avatarUrl} size={80} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><h1 className="text-3xl font-bold">{s.fullName}</h1><StatusBadge status={s.status} /></div>
          <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-muted"><span className="flex items-center gap-1.5"><Phone className="h-4 w-4" />{formatUzPhone(s.phone)}</span>{s.email && <span>{s.email}</span>}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {current.length === 0 ? <span className="rounded-full bg-coral/20 px-2.5 py-0.5 text-xs font-bold text-[#b24a22] dark:text-coral">{t("noGroupYet")}</span> : current.map((e) => <Link key={e.id} href={`/admin/groups/${e.group.id}`} className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-semibold ring-1 ring-line hover:bg-primary/10">{e.group.name}<LevelBadge level={e.group.level} /></Link>)}
          </div>
        </div>
        {isAdmin && (
          <div className="flex flex-col items-start gap-2">
            <PersonActions
              kind="student" person={{ id: s.id, fullName: s.fullName, phone: s.phone, status: s.status }}
              studentForm={{ id: s.id, fullName: s.fullName, phone: s.phone, email: s.email ?? "", dateOfBirth: s.dateOfBirth ? s.dateOfBirth.toISOString().slice(0, 10) : "", guardianPhone: s.guardianPhone ?? "", groupId: "" }}
            />
            <span className="flex items-center gap-2 text-sm text-muted">{t("sendCreds")}<ComingSoon /></span>
          </div>
        )}
      </div>

      <Tabs base={base} current={tab} items={[
        { key: "overview", label: t("tabs.overview") }, { key: "groups", label: t("tabs.groups") },
        { key: "attendance", label: t("tabs.attendance") }, ...(canSeeMoney ? [{ key: "payments", label: t("tabs.payments") }] : []),
      ]} />

      {tab === "overview" && (
        <div className="grid items-start gap-5 xl:grid-cols-[1fr_1.4fr]">
          <Section title={t("overview.profile")}>
            <dl className="space-y-3">
              {[
                [CalendarDays, t("overview.dob"), s.dateOfBirth ? formatDay(locale, s.dateOfBirth) : t("overview.none")],
                [MapPin, t("overview.address"), `${regionLabel}, ${s.district}${s.address ? `, ${s.address}` : ""}`],
                [ShieldCheck, t("overview.guardian"), s.guardianPhone ? formatUzPhone(s.guardianPhone) : t("overview.none")],
                ...(isAdmin && s.adminNote ? [[StickyNote, t("overview.note"), s.adminNote]] : []),
                [CalendarDays, t("overview.registered"), formatDay(locale, s.createdAt)],
                [CalendarDays, t("overview.lastLogin"), s.lastLoginAt ? formatDay(locale, s.lastLoginAt) : "—"],
              ].map(([Icon, label, value], i) => {
                const I = Icon as typeof Phone;
                return <div key={i} className="flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><I className="h-4 w-4" /></span><div><dt className="text-sm text-muted">{label as string}</dt><dd className="font-semibold">{value as string}</dd></div></div>;
              })}
            </dl>
          </Section>
          <Section title={t("overview.answers")}>
            {Object.keys(answers).length ? <LearningSummary answers={answers} /> : <p className="text-muted">{t("overview.noAnswers")}</p>}
          </Section>
          {hwProgress && <HomeworkProgressCard p={hwProgress} />}
          {parents && <div className="xl:col-span-2"><ParentsSection studentId={id} rows={parents} canManage={isAdmin} guardianPhone={s.guardianPhone} /></div>}
          <TelegramSection user={user} studentId={id} self={false} />
        </div>
      )}

      {tab === "groups" && (
        <div className="space-y-5">
          {s.enrollments.length === 0 && <EmptyState compact title={t("groupsTab.none")} />}
          {[[t("groupsTab.current"), current], [t("groupsTab.past"), past]].map(([title, list]) => (list as typeof current).length > 0 && (
            <Section key={title as string} title={title as string}>
              <ul className="divide-y divide-line/70">
                {(list as typeof current).map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div>
                      <Link href={`/admin/groups/${e.group.id}`} className="flex items-center gap-2 font-display font-semibold hover:text-primary">{e.group.name}<LevelBadge level={e.group.level} /></Link>
                      <p className="text-sm text-muted">{e.group.teacher?.fullName ?? ""}{e.note ? ` · ${e.note}` : ""}</p>
                    </div>
                    <div className="text-right text-sm text-muted">
                      <StatusBadge status={e.status} label={t(`groupsTab.${e.status}` as never)} />
                      <p className="mt-1">{t("groupsTab.joined", { date: formatDay(locale, e.joinedAt) })}{e.leftAt ? ` · ${t("groupsTab.left", { date: formatDay(locale, e.leftAt) })}` : ""}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </Section>
          ))}
        </div>
      )}

      {tab === "attendance" && attendance && <StudentAttendanceView data={attendance} baseHref={`${base}?tab=attendance`} />}
      {tab === "payments" && billing && <StudentPaymentsTab studentId={id} billing={billing} isAdmin={isAdmin} canRecord={can(user, "payment:record", money)} today={localDateKey(nowD)} />}
    </div>
  );
}
