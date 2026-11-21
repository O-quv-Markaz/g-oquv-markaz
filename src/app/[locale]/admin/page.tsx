import { BookUser, CalendarClock, DoorOpen, GraduationCap, UserRoundX, Users, Wallet, Percent, AlertCircle } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EmptyState, Section } from "@/components/admin/common";
import { GroupCard } from "@/components/admin/GroupCard";
import { Mascot } from "@/components/brand/Mascot";
import { ClayTile } from "@/components/ui/ClayIcon";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { AnimatedNumber, Floaty, Item, Stagger, TiltCard } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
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

  const now = new Date();
  const [groups, counts] = await Promise.all([scheduleGroups(user), isAdmin ? adminCounts() : teacherCounts(user.id)]);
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

      <Section title={td("today")} action={<Link href="/admin/schedule" className="font-display text-sm font-semibold text-primary hover:underline">{td("viewAll")}</Link>}>
        {lessons.length === 0 ? (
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

      {isAdmin && (
        <div className="grid gap-4 md:grid-cols-3" data-testid="demo-cards">
          {[{ Icon: Percent, label: td("attendance"), v: "94%" }, { Icon: Wallet, label: td("income"), v: "48 600 000" }, { Icon: AlertCircle, label: td("debtors"), v: "7" }].map(({ Icon, label, v }) => (
            <div key={label} aria-disabled className="card relative overflow-hidden border-2 border-dashed border-sun/60 p-5">
              <div className="flex items-start justify-between gap-2"><span className="grid h-11 w-11 place-items-center rounded-2xl bg-sun/25 text-[#8a6100] dark:text-sun"><Icon className="h-5 w-5" /></span><ComingSoon /></div>
              <p className="mt-3 font-display text-3xl font-bold opacity-40">{v}</p>
              <p className="flex items-center gap-2 text-sm font-semibold text-muted">{label}<span className="rounded-full bg-sun/30 px-2 py-0.5 text-[10px] font-bold">{tc("demo")}</span></p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
