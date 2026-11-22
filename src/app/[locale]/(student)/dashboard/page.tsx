import { ArrowRight } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Mascot } from "@/components/brand/Mascot";
import { WeeklyChart } from "@/components/layout/WeeklyChartLazy";
import { Button } from "@/components/ui/Button";
import { ClayIcon } from "@/components/ui/ClayIcon";
import { AnimatedNumber, Blob, Floaty, Item, ProgressBar, ProgressRing, Stagger, TiltCard } from "@/components/ui/motion";
import { LEVELS, levelIndex } from "@/lib/onboarding";
import { loadAnswers } from "@/lib/onboarding-db";
import { myGroupsView } from "@/lib/queries";
import { MyGroupCard } from "@/components/schedule/MyGroupCard";
import { NextLessonCard } from "@/components/schedule/NextLessonCard";
import { Link } from "@/i18n/navigation";
import { AttendanceCard } from "@/components/attendance/AttendanceCard";
import { getStudentCard } from "@/lib/attendance-views";
import { getNow } from "@/lib/now";
import { loadHolidays } from "@/lib/holiday-db";
import { addDaysToKey, localDateKey as _ldk } from "@/lib/schedule";
import { PaymentBanner, PaymentCard } from "@/components/billing/MyPaymentBits";
import { getStudentBilling } from "@/lib/billing-views";
import { goalProgress } from "@/lib/learn-core";
import { continueLearning, secondsToday } from "@/lib/learn-views";
import { dashboardBoard, weeklyXp } from "@/lib/leaderboard";
import { dueCount } from "@/lib/practice";
import { studentQuizzes } from "@/lib/quiz-db";
import { studentAnnouncements } from "@/lib/announcement-db";
import { AnnouncementCards } from "@/components/announcements/AnnouncementCards";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

const skills = [
  { key: "reading", skill: "READING" },
  { key: "listening", skill: "LISTENING" },
  { key: "speaking", skill: "SPEAKING" },
  { key: "writing", skill: "WRITING" },
] as const;

export default async function Dashboard({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const now = getNow();
  const [answers, groups, card, billing, cont, studiedToday, board, week, due] = await Promise.all([loadAnswers(user.id), myGroupsView(user.id), getStudentCard(user.id, now), getStudentBilling(user.id, now), continueLearning(user), secondsToday(user.id, now), dashboardBoard(user, now), weeklyXp(user.id, now), dueCount(user.id, now)]);
  const announcements = (await studentAnnouncements(user, now, 3));
  const testsDue = ((await studentQuizzes(user, now)) ?? []).filter((q) => q.bucket === "available");
  const weekdayFmt = new Intl.DateTimeFormat(locale === "uz" ? "uz-Latn-UZ" : locale === "ru" ? "ru-RU" : "en-GB", { weekday: "short", timeZone: "Asia/Tashkent" });
  const weekData = week.map((w) => ({ d: weekdayFmt.format(new Date(`${w.dayKey}T12:00:00+05:00`)), v: w.xp }));
  const tlb = await getTranslations("lb");
  const tann = await getTranslations("ann.student");
  const nowIso = now.toISOString();
  const holidays = await loadHolidays(addDaysToKey(_ldk(now), -7), addDaysToKey(_ldk(now), 60));
  const tm = await getTranslations("my");
  const [t, ts, tc, to] = await Promise.all([
    getTranslations("dashboard"), getTranslations("landing.skills"), getTranslations("common"), getTranslations("onboarding.q"),
  ]);

  // Real: daily goal, continue learning, streak, XP chart, leaderboard widget, words due. Nothing on this page is demo data any more.
  const goal = Number(answers.dailyGoal ?? 15);
  const gp = goalProgress(studiedToday, goal); // REAL minutes studied today (lessons and materials) against the goal from the survey
  const done = gp.minutes;
  const tdash = await getTranslations("lrn.dash");
  const from = String(answers.currentLevel ?? "beginner");
  const to2 = String(answers.targetLevel ?? "B1");
  const label = (k: "currentLevel" | "targetLevel", v: string) => (v === "beginner" ? "A0" : v === "unknown" ? "?" : /^[ABC]\d$/.test(v) ? v : to(`${k}.options.${v}` as never));
  const a = levelIndex(from === "unknown" ? "beginner" : from);
  const b = Math.max(levelIndex(to2), a + 1);
  const pathPct = Math.min(95, Math.round(((a + 0.4) / b) * 100));
  const first = user.fullName.split(" ")[0] ?? user.fullName;
  void LEVELS;

  return (
    <Stagger gap={0.07} className="grid gap-5 xl:grid-cols-[1fr_340px]">
      <div className="space-y-5">
        <Item>
          <div className="relative overflow-hidden rounded-tile bg-gradient-to-br from-primary to-deep p-7 text-white shadow-lift sm:p-9">
            <Blob className="-right-10 -top-16 h-64 w-64" color="rgb(var(--sun))" />
            <Blob className="bottom-[-5rem] left-1/3 h-56 w-56" color="rgb(var(--pink))" delay={5} />
            <div className="relative grid items-center gap-4 sm:grid-cols-[1fr_auto]">
              <div>
                <h1 className="text-balance text-4xl font-bold sm:text-5xl">{t("greeting", { name: first })}</h1>
                <p className="mt-2 max-w-md text-white/85">{t("greetingText", { minutes: goal })}</p>
                <Link href={cont ? `/learn/${cont.courseId}/${cont.lessonId}` : "/learn"} className="mt-6 inline-block" data-testid="hero-start"><Button variant="sun" type="button">{t("start")}</Button></Link>
              </div>
              <Floaty className="hidden sm:block"><Mascot size={190} /></Floaty>
            </div>
          </div>
        </Item>

        {billing.next && (billing.next.status === "DUE_SOON" || billing.next.status === "OVERDUE") && <Item><PaymentBanner next={billing.next} locale={locale} /></Item>}

        <Item>
          {groups.length === 0 ? (
            <div className="card flex flex-wrap items-center gap-4 p-6" data-testid="no-group">
              <Mascot size={96} mood="happy" />
              <div className="min-w-0 flex-1"><h2 className="text-xl font-semibold">{tm("noGroupTitle")}</h2><p className="mt-1 text-muted">{tm("noGroupText")}</p></div>
            </div>
          ) : (
            <div className="grid gap-5 lg:grid-cols-2">
              <MyGroupCard group={groups[0]!} />
              <NextLessonCard holidays={holidays} nowIso={nowIso} groups={groups.map((g) => ({ id: g.id, name: g.name, room: g.room, status: g.status, startDate: g.startDate, endDate: g.endDate, schedule: g.schedule }))} />
            </div>
          )}
          {groups.length > 0 && <div className="mt-5"><AttendanceCard data={card} /></div>}
          {groups.length > 0 && <Link href="/schedule" className="mt-2 inline-block font-display text-sm font-semibold text-primary underline-offset-4 hover:underline">{tm("viewSchedule")}</Link>}
        </Item>

        {billing.invoices.length > 0 && <Item><PaymentCard billing={billing} locale={locale} /></Item>}

        <div className="grid gap-5 md:grid-cols-2">
          <Item>
            <TiltCard className="card flex h-full items-center gap-5 p-6">
              <ProgressRing value={gp.percent} color="rgb(var(--mint))">
                <div>
                  <AnimatedNumber value={gp.percent} className="font-display text-3xl font-bold" />
                  <span className="font-display text-lg font-bold">%</span>
                </div>
              </ProgressRing>
              <div>
                <h2 className="text-xl font-semibold">{t("goal")}</h2>
                <p className="text-muted" data-testid="goal-text">{t("goalText", { done, total: goal })}</p>
              </div>
            </TiltCard>
          </Item>
          <Item>
            <TiltCard className="card h-full p-6">
              <h2 className="text-xl font-semibold">{t("path")}</h2>
              <p className="mt-1 font-display text-3xl font-bold text-primary">{t("pathText", { from: label("currentLevel", from), to: label("targetLevel", to2) })}</p>
              <ProgressBar value={pathPct} color="linear-gradient(90deg, rgb(var(--primary)), rgb(var(--mint)))" className="mt-4" />
              <p className="mt-2 text-sm text-muted">{pathPct}%</p>
            </TiltCard>
          </Item>
        </div>

        <Item>
          <TiltCard className="card flex flex-wrap items-center gap-4 p-6">
            <ClayIcon kind="vocab" size={56} />
            <div className="min-w-0 flex-1"><h2 className="text-xl font-semibold">{t("wordsDue", { n: due })}</h2><p className="text-muted">{due > 0 ? t("wordsDueText") : t("wordsDoneText")}</p></div>
            <Link href={due > 0 ? "/practice/flashcards?deck=due" : "/practice"} data-testid="due-card-start"><Button variant="ghost" type="button">{due > 0 ? t("startReview") : t("openPractice")} <ArrowRight className="h-4 w-4" /></Button></Link>
          </TiltCard>
        </Item>

        {announcements.length > 0 && (
          <Item><section className="card p-6" data-testid="dash-announcements"><h2 className="mb-3 text-xl font-semibold">{tann("title")}</h2><AnnouncementCards items={announcements} compact /></section></Item>
        )}

        {testsDue.length > 0 && (
          <Item>
            <TiltCard className="card flex flex-wrap items-center gap-4 p-6">
              <ClayIcon kind="grammar" size={56} />
              <div className="min-w-0 flex-1"><h2 className="text-xl font-semibold" data-testid="tests-due">{t("testsDue", { n: testsDue.length })}</h2><p className="truncate text-muted">{testsDue[0]!.title}{testsDue[0]!.closesAt ? ` · ${t("testsCloses")}` : ""}</p></div>
              <Link href="/challenges?tab=tests" data-testid="tests-due-start"><Button variant="ghost" type="button">{t("openTests")} <ArrowRight className="h-4 w-4" /></Button></Link>
            </TiltCard>
          </Item>
        )}

        <Item>
          <TiltCard className="card p-6">
            <h2 className="text-xl font-semibold">{tdash("continueTitle")}</h2>
            {cont ? (
              <div className="mt-4 flex items-center gap-4" data-testid="continue-card">
                <ClayIcon kind="vocab" size={64} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-lg font-semibold" data-testid="continue-title">{cont.lessonTitle}</p>
                  <p className="text-sm text-muted">{tdash("continueText", { course: cont.courseTitle, percent: cont.percent })}</p>
                  <ProgressBar value={cont.percent} className="mt-3" />
                </div>
                <Link href={`/learn/${cont.courseId}/${cont.lessonId}`} data-testid="continue-resume"><Button variant="ghost" type="button" className="hidden sm:inline-flex">{tdash("resume")} <ArrowRight className="h-4 w-4" /></Button></Link>
              </div>
            ) : (
              <div className="mt-4 flex flex-wrap items-center gap-4" data-testid="continue-empty">
                <ClayIcon kind="vocab" size={64} />
                <p className="min-w-0 flex-1 text-muted">{tdash("allDone")}</p>
                <Link href="/learn"><Button variant="ghost" type="button">{tdash("start")} <ArrowRight className="h-4 w-4" /></Button></Link>
              </div>
            )}
          </TiltCard>
        </Item>

        <Item>
          <h2 className="mb-3 text-xl font-semibold">{t("buildSkills")}</h2>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {skills.map(({ key, skill }) => (
              <TiltCard key={key} className="card">
                <Link href={`/library?skill=${skill}`} data-testid={`skill-${key}`} className="block p-5">
                  <ClayIcon kind={key} size={56} />
                  <p className="mt-3 font-display font-semibold">{ts(`${key}.name`)}</p>
                  <p className="mt-1 text-sm font-semibold text-primary">{t("openLibrary")} →</p>
                </Link>
              </TiltCard>
            ))}
          </div>
        </Item>

        <Item>
          <div className="card p-6">
            <h2 className="text-xl font-semibold">{t("week")}</h2>
            <WeeklyChart data={weekData} label={t("week")} />
          </div>
        </Item>
      </div>

      <Item>
        <aside className="card p-6 xl:sticky xl:top-5">
          <div className="flex items-center gap-3">
            <ClayIcon kind="trophy" size={48} />
            <h2 className="text-xl font-semibold">{t("leaderboard")}</h2>
          </div>
          {board.rows.length === 0 ? <p className="mt-5 text-muted" data-testid="board-empty">{tlb("empty")}</p> : (
            <ol className="mt-5 space-y-2.5" data-testid="dash-board">
              {[...board.rows, ...(board.me ? [board.me] : [])].map((r) => (
                <li key={r.userId} data-testid="dash-board-row" className={cn("flex items-center gap-3 rounded-2xl p-3", r.you ? "bg-primary/10 ring-2 ring-primary/40" : "bg-surface-2")}>
                  <span className="w-6 text-center font-display font-bold text-muted">{r.rank}</span>
                  <UserAvatar name={r.name} url={r.avatarUrl} size={40} />
                  <span className="min-w-0 flex-1"><span className="block truncate font-display font-semibold">{r.you ? tlb("you") : r.name}</span><span className="text-xs text-muted">{tlb("level")} {r.level}</span></span>
                  <span className="text-sm font-bold"><AnimatedNumber value={r.xp} /> <span className="font-normal text-muted">XP</span></span>
                </li>
              ))}
            </ol>
          )}
          <Link href="/leaderboard" className="mt-4 inline-block font-display text-sm font-semibold text-primary underline-offset-4 hover:underline">{tlb("title")} →</Link>
        </aside>
      </Item>
    </Stagger>
  );
}
