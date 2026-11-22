import { BookCheck, Flame, GraduationCap, Percent, Timer } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EmptyState, PageHeader } from "@/components/admin/common";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { AnimatedNumber, ProgressBar, ProgressRing, TiltCard } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import { getStudentAttendance } from "@/lib/attendance-views";
import { goalProgress } from "@/lib/learn-core";
import { studentProgress } from "@/lib/learn-views";
import { loadAnswers } from "@/lib/onboarding-db";
import { getNow } from "@/lib/now";
import { localDateKey } from "@/lib/schedule";
import { requireUser } from "@/lib/session";
import { monthShort } from "@/lib/weekday";

export default async function ProgressPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const now = getNow();
  const [p, att, answers, t, tp] = await Promise.all([studentProgress(user, now), getStudentAttendance(user.id, localDateKey(now).slice(0, 7), now), loadAnswers(user.id), getTranslations("lrn.prog"), getTranslations("lrn.learn")]);
  const goal = Number(answers.dailyGoal ?? 15);
  const g = goalProgress(p.secondsToday, goal);
  const max = Math.max(10, ...p.week.map((d) => d.minutes));
  const stats = [
    { Icon: GraduationCap, label: t("coursesDone"), v: p.coursesCompleted, tone: "bg-primary/15 text-primary", id: "courses-done" },
    { Icon: BookCheck, label: t("lessonsDone"), v: p.lessonsCompleted, tone: "bg-mint/25 text-[#058a68] dark:text-mint", id: "lessons-done" },
    { Icon: Flame, label: t("streak"), v: p.streak, tone: "bg-coral/20 text-[#b24a22] dark:text-coral", id: "streak" },
    { Icon: Timer, label: t("today"), v: g.minutes, tone: "bg-sun/30 text-[#8a6100] dark:text-sun", id: "today-min" },
  ];
  return (
    <div className="space-y-5" data-testid="progress-page">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map(({ Icon, label, v, tone, id }) => (
          <TiltCard key={id} className="card p-5"><span className={`grid h-11 w-11 place-items-center rounded-2xl ${tone}`}><Icon className="h-5 w-5" /></span><p className="mt-3 font-display text-4xl font-bold" data-testid={`p-${id}`}><AnimatedNumber value={v} /></p><p className="text-sm font-semibold text-muted">{label}</p></TiltCard>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <section className="card p-5 sm:p-6"><h2 className="text-xl font-semibold">{t("week")}</h2>
          <div className="mt-4 flex h-44 items-end gap-2" data-testid="week-chart" role="img" aria-label={t("week")}>
            {p.week.map((d) => (
              <div key={d.date} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                <span className="text-xs font-bold text-muted">{d.minutes}</span>
                <div className="w-full rounded-t-xl bg-gradient-to-t from-primary to-mint" style={{ height: `${Math.max(4, (d.minutes / max) * 100)}%` }} />
                <span className="text-xs font-semibold text-muted">{Number(d.date.slice(8))}<br />{monthShort(locale, d.date.slice(0, 7))}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted">{t("ruleHint")}</p>
        </section>
        <section className="card flex flex-col gap-4 p-5 sm:p-6">
          <div className="flex items-center gap-5"><ProgressRing value={g.percent} color="rgb(var(--mint))" size={110} stroke={12}><span className="font-display text-2xl font-bold" data-testid="goal-percent">{g.percent}%</span></ProgressRing>
            <div><h2 className="text-xl font-semibold">{t("goal")}</h2><p className="text-muted" data-testid="goal-text">{t("goalText", { done: g.minutes, goal })}</p></div></div>
          <div className="flex items-center gap-4 rounded-2xl bg-surface-2 p-4 ring-1 ring-line"><span className="grid h-11 w-11 place-items-center rounded-2xl bg-pink/15 text-pink"><Percent className="h-5 w-5" /></span>
            <div><p className="text-sm font-semibold text-muted">{t("attendance")}</p><p className="font-display text-2xl font-bold" data-testid="att-percent">{att.percent === null ? t("noAttendance") : `${att.percent}%`}</p></div></div>
          <p className="flex items-center gap-2 text-sm font-semibold text-muted">{t("xpSoon")}<ComingSoon /></p>
        </section>
      </div>
      <section className="card p-5 sm:p-6"><h2 className="mb-3 text-xl font-semibold">{t("perCourse")}</h2>
        {p.courses.length === 0 ? <EmptyState compact title={tp("emptyTitle")} text={tp("emptyText")} mood="happy" /> : (
          <ul className="space-y-4" data-testid="course-progress">{p.courses.map((c) => (
            <li key={c.id}><div className="mb-1 flex flex-wrap items-center justify-between gap-2"><Link href={`/learn/${c.id}`} className="font-display font-semibold hover:text-primary">{c.title}</Link><span className="text-sm font-semibold text-muted">{tp("lessonsDone", { done: c.done, total: c.lessons })} · {c.percent}%</span></div><ProgressBar value={c.percent} color="rgb(var(--mint))" /></li>))}</ul>)}
      </section>
    </div>
  );
}
