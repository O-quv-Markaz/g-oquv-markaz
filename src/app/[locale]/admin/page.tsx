import { BookUser, CalendarClock, DoorOpen, GraduationCap, UserRoundX, Users, Wallet, Percent, AlertCircle } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EmptyState, Section } from "@/components/admin/common";
import { GroupCard } from "@/components/admin/GroupCard";
import { Mascot } from "@/components/brand/Mascot";
import { ClayTile } from "@/components/ui/ClayIcon";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { AnimatedNumber, Floaty, Item, Stagger, TiltCard } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import { getSummary } from "@/lib/attendance-views";
import { teacherLearning } from "@/lib/learn-views";
import { BillingCards } from "@/components/billing/BillingCards";
import { getBillingSummary, scopeOf } from "@/lib/billing-views";
import { RateNote } from "@/components/attendance/RateNote";
import { AttentionCard } from "@/components/admin/AttentionCard";
import { MyPayrollCard } from "@/components/accounting/MyPayrollCard";
import { attentionItems } from "@/lib/attention";
import { loadHolidays } from "@/lib/holiday-db";
import { localDateKey as _ldk } from "@/lib/schedule";
import { getNow } from "@/lib/now";
import { adminCounts, scheduleGroups, teacherCounts } from "@/lib/queries";
import { getLessonsForDate, type GroupLike } from "@/lib/schedule";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export default async function AdminHome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const isAdmin = user.role === "ADMIN";
  const t = await getTranslations("admin");
  const td = await getTranslations("admin.dash");
  const tc = await getTranslations("common");

  const now = getNow();
  const ta = await getTranslations("att.dash");
  const tg = await getTranslations("lrn.grp");
  const [learningRows, groups, counts, summary, billing] = await Promise.all([isAdmin ? Promise.resolve([]) : teacherLearning(user.id), scheduleGroups(user), isAdmin ? adminCounts() : teacherCounts(user.id), getSummary(user, now), getBillingSummary(scopeOf(user), now)]);
  const [attention, holidays] = await Promise.all([attentionItems(user, now), loadHolidays(_ldk(now), _ldk(now))]);
  const holiday = holidays[0] ?? null;
  const active = groups.filter((g) => g.status === "ACTIVE");
  const likes: GroupLike[] = active.map((g) => ({ id: g.id, status: g.status, startDate: new Date(g.startDate), endDate: g.endDate ? new Date(g.endDate) : null, schedule: g.schedule }));
  const lessons = getLessonsForDate(likes, now);
  const byId = new Map(active.map((g) => [g.id, g]));

  const stats = isAdmin
    ? [
        { Icon: Users, tone: 4, label: td("students"), n: (counts as Awaited<ReturnType<typeof adminCounts>>).students },
        { Icon: GraduationCap, tone: 3, label: td("activeGroups"), n: (counts as Awaited<ReturnType<typeof adminCounts>>).groups },
        { Icon: BookUser, tone: 1, label: td("teachers"), n: (counts as Awaited<ReturnType<typeof adminCounts>>).teachers },
        { Icon: UserRoundX, tone: 0, label: td("noGroup"), n: (counts as Awaited<ReturnType<typeof adminCounts>>).noGroup, href: "/admin/students?nogroup=1" },
      ]
    : [
        { Icon: GraduationCap, tone: 3, label: td("myGroups"), n: (counts as Awaited<ReturnType<typeof teacherCounts>>).groups, href: "/admin/groups" },
        { Icon: Users, tone: 4, label: td("myStudents"), n: (counts as Awaited<ReturnType<typeof teacherCounts>>).students, href: "/admin/students" },
        { Icon: CalendarClock, tone: 1, label: td("today"), n: lessons.length, href: "/admin/schedule" },
      ];

  return (
    <div className="space-y-5">
      <div className="relative overflow-hidden rounded-tile bg-gradient-to-br from-primary to-deep p-7 text-white shadow-lift sm:p-9">
        <div className="grid items-center gap-4 sm:grid-cols-[1fr_auto]">
          <div>
            {!isAdmin && <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold">{t("roleTeacher")}</span>}
            <h1 className="mt-2 text-balance text-4xl font-bold">{t("welcome", { name: user.fullName.split(" ")[0] ?? "" })}</h1>
          </div>
          <Floaty className="hidden sm:block"><Mascot size={150} /></Floaty>
        </div>
      </div>

      <Stagger gap={0.07} className={cn("grid gap-4", isAdmin ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-1 sm:grid-cols-3")}>
        {stats.map(({ Icon, tone, label, n, href }) => {
          const card = (
            <TiltCard className="card h-full p-5">
              <ClayTile tone={tone} size={52}><Icon className="h-6 w-6" strokeWidth={2.3} /></ClayTile>
              <p className="mt-3 font-display text-4xl font-bold" data-testid={`stat-${label}`}><AnimatedNumber value={n} /></p>
              <p className="text-sm font-semibold text-muted">{label}</p>
            </TiltCard>
          );
          return <Item key={label}>{href ? <Link href={href} className="block h-full">{card}</Link> : card}</Item>;
        })}
      </Stagger>

      <AttentionCard items={attention} />
      {!isAdmin && <MyPayrollCard user={user} />}

      <Section title={td("today")} action={<Link href="/admin/schedule" className="font-display text-sm font-semibold text-primary hover:underline">{td("viewAll")}</Link>}>
        {holiday && <p className="mb-2 rounded-2xl bg-sun/25 px-4 py-2 font-display font-semibold text-[#8a6100]" data-testid="today-holiday">{td("holiday", { name: holiday.name })}</p>}
        {lessons.length === 0 || holiday ? (
          <EmptyState compact title={td("noLessons")} text={td("noLessonsText")} mood="happy" />
        ) : (
          <ul className="space-y-2" data-testid="today-lessons">
            {lessons.map((l, i) => {
              const g = byId.get(l.groupId)!;
              const live = l.startsAt <= now && now < l.endsAt;
              const past = l.endsAt <= now;
              return (
                <li key={`${l.groupId}-${i}`}>
                  <Link href={`/admin/groups/${g.id}`} className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl p-3.5 ring-1 transition-colors hover:bg-primary/5", live ? "bg-primary/10 ring-primary" : "bg-surface-2 ring-line", past && "opacity-60")}>
                    <span className="w-36 shrink-0 whitespace-nowrap font-display text-lg font-bold">{l.startTime}–{l.endTime}</span>
                    <span className="min-w-0 flex-1"><span className="block truncate font-display font-semibold">{g.name}</span>
                      <span className="flex flex-wrap gap-x-3 text-sm text-muted">{isAdmin && g.teacher && <span>{td("withTeacher", { name: g.teacher.fullName })}</span>}{g.room && <span className="flex items-center gap-1"><DoorOpen className="h-3.5 w-3.5" />{g.room}</span>}<span>{td("students_n", { n: g.activeCount })}</span></span></span>
                    {live && <span className="rounded-full bg-pink px-2.5 py-0.5 text-xs font-bold text-white">{td("inProgress")}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      {!isAdmin && active.length > 0 && (
        <Section title={td("myGroups")}><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{active.slice(0, 6).map((g) => <GroupCard key={g.id} g={g} />)}</div></Section>
      )}

      <div className="grid gap-4 md:grid-cols-3" data-testid="attendance-cards">
        <TiltCard className="card p-5" >
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-mint/25 text-[#058a68] dark:text-mint"><Percent className="h-5 w-5" /></span>
          <p className="mt-3 font-display text-4xl font-bold" data-testid="rate-today">{summary.today.percent === null ? "—" : <><AnimatedNumber value={summary.today.percent} />%</>}</p>
          <p className="text-sm font-semibold text-muted">{ta("todayRate")}</p>
          <p className="mt-1 text-sm text-muted">{summary.today.percent === null ? ta("noData") : `${ta("present", { n: summary.today.present })} · ${ta("absentN", { n: summary.today.absent })}`}</p>
        </TiltCard>
        <TiltCard className="card p-5">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-primary/15 text-primary"><CalendarClock className="h-5 w-5" /></span>
          <p className="mt-3 font-display text-4xl font-bold" data-testid="rate-week">{summary.week.percent === null ? "—" : <><AnimatedNumber value={summary.week.percent} />%</>}</p>
          <p className="text-sm font-semibold text-muted">{ta("weekRate")}</p>
        </TiltCard>
        <TiltCard className="card p-5">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-pink/15 text-pink"><AlertCircle className="h-5 w-5" /></span>
          <p className="mt-3 font-display text-4xl font-bold" data-testid="absent3-count"><AnimatedNumber value={summary.absentStreak.length} /></p>
          <p className="text-sm font-semibold text-muted">{ta("absent3")}</p>
          {summary.absentStreak.length === 0 ? <p className="mt-1 text-sm text-muted">{ta("none")}</p> : (
            <ul className="mt-2 space-y-1" data-testid="absent3-list">
              {summary.absentStreak.slice(0, 4).map((a) => <li key={a.studentId} className="flex justify-between gap-2 text-sm"><Link href={`/admin/students/${a.studentId}?tab=attendance`} className="truncate font-semibold hover:text-primary">{a.name}</Link><span className="shrink-0 text-muted">{ta("run", { n: a.run })}</span></li>)}
            </ul>
          )}
        </TiltCard>
      </div>
      <RateNote />

      {!isAdmin && (
        <Section title={tg("card")} action={<Link href="/admin/courses" className="font-display text-sm font-semibold text-primary hover:underline">{td("viewAll")}</Link>}>
          {learningRows.length === 0 || learningRows.every((r) => r.courses === 0) ? <p className="text-muted" data-testid="learning-card-empty">{tg("cardEmpty")}</p> : (
            <ul className="space-y-2" data-testid="learning-card">{learningRows.filter((r) => r.courses > 0).map((r) => <li key={r.id}><Link href={`/admin/groups/${r.id}?tab=learning`} className="flex items-center justify-between gap-2 rounded-2xl bg-surface-2 px-4 py-3 ring-1 ring-line hover:bg-primary/5"><span className="truncate font-display font-semibold">{tg("cardGroup", { name: r.name, percent: r.percent ?? 0, n: r.students })}</span></Link></li>)}</ul>
          )}
        </Section>
      )}
      <BillingCards summary={billing} locale={locale} />
    </div>
  );
}
