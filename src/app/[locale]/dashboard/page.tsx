import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";
import { Mascot } from "@/components/brand/Mascot";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { WeeklyChart } from "@/components/layout/WeeklyChart";
import { Button } from "@/components/ui/Button";
import { ClayIcon } from "@/components/ui/ClayIcon";
import { AnimatedNumber, Blob, Floaty, Item, ProgressBar, ProgressRing, Stagger, TiltCard } from "@/components/ui/motion";
import { cn } from "@/lib/utils";

const board = [
  { name: "Aziza K.", pts: 2480, color: "bg-sun" },
  { name: "Javohir R.", pts: 2310, color: "bg-coral" },
  { name: "Madina", pts: 2195, color: "bg-primary", me: true },
  { name: "Sardor T.", pts: 1980, color: "bg-mint" },
];

const skills = [
  { key: "reading", value: 72, color: "rgb(var(--pink))" },
  { key: "listening", value: 55, color: "rgb(var(--coral))" },
  { key: "speaking", value: 38, color: "rgb(var(--sun))" },
  { key: "writing", value: 64, color: "rgb(var(--mint))" },
] as const;

export default function Dashboard({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = use(params);
  setRequestLocale(locale);
  const t = useTranslations("dashboard");
  const ts = useTranslations("landing.skills");
  const tc = useTranslations("common");

  return (
    <DashboardShell>
      <Stagger gap={0.07} className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          {/* greeting hero */}
          <Item>
            <div className="relative overflow-hidden rounded-tile bg-gradient-to-br from-primary to-deep p-7 text-white shadow-lift sm:p-9">
              <Blob className="-right-10 -top-16 h-64 w-64" color="rgb(var(--sun))" />
              <Blob className="bottom-[-5rem] left-1/3 h-56 w-56" color="rgb(var(--pink))" delay={5} />
              <div className="relative grid items-center gap-4 sm:grid-cols-[1fr_auto]">
                <div>
                  <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold">{tc("demo")}</span>
                  <h1 className="mt-3 text-4xl font-bold sm:text-5xl">{t("greeting")}</h1>
                  <p className="mt-2 max-w-md text-white/85">{t("greetingText")}</p>
                  <Button variant="sun" className="mt-6">{t("start")}</Button>
                </div>
                <Floaty className="hidden sm:block"><Mascot size={190} /></Floaty>
              </div>
            </div>
          </Item>

          <div className="grid gap-5 md:grid-cols-[1fr_1.3fr]">
            <Item>
              <TiltCard className="card flex h-full items-center gap-5 p-6">
                <ProgressRing value={70} color="rgb(var(--mint))">
                  <div>
                    <AnimatedNumber value={70} className="font-display text-3xl font-bold" />
                    <span className="font-display text-lg font-bold">%</span>
                  </div>
                </ProgressRing>
                <div>
                  <h2 className="text-xl font-semibold">{t("goal")}</h2>
                  <p className="text-muted">{t("goalText", { done: 21, total: 30 })}</p>
                </div>
              </TiltCard>
            </Item>
            <Item>
              <TiltCard className="card h-full p-6">
                <h2 className="text-xl font-semibold">{t("continue")}</h2>
                <div className="mt-4 flex items-center gap-4">
                  <ClayIcon kind="vocab" size={64} />
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-lg font-semibold">{t("continueTitle")}</p>
                    <p className="text-sm text-muted">{t("continueText")}</p>
                    <ProgressBar value={60} className="mt-3" />
                  </div>
                </div>
                <Button variant="ghost" className="mt-5 w-full">{t("resume")} <ArrowRight className="h-4 w-4" /></Button>
              </TiltCard>
            </Item>
          </div>

          {/* skill tiles */}
          <Item>
            <h2 className="mb-3 text-xl font-semibold">{t("skills")}</h2>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {skills.map(({ key, value, color }) => (
                <TiltCard key={key} className="card p-5">
                  <ClayIcon kind={key} size={56} />
                  <p className="mt-3 font-display font-semibold">{ts(`${key}.name`)}</p>
                  <ProgressBar value={value} color={color} className="mt-2 h-2.5" />
                  <p className="mt-1.5 text-sm text-muted"><AnimatedNumber value={value} />%</p>
                </TiltCard>
              ))}
            </div>
          </Item>

          <Item>
            <div className="card p-6">
              <h2 className="text-xl font-semibold">{t("week")}</h2>
              <WeeklyChart />
            </div>
          </Item>
        </div>

        {/* leaderboard */}
        <Item>
          <aside className="card p-6 xl:sticky xl:top-5">
            <div className="flex items-center gap-3">
              <ClayIcon kind="trophy" size={48} />
              <h2 className="text-xl font-semibold">{t("leaderboard")}</h2>
            </div>
            <ol className="mt-5 space-y-2.5">
              {board.map((r, i) => (
                <li key={r.name} className={cn("flex items-center gap-3 rounded-2xl p-3", r.me ? "bg-primary/10 ring-2 ring-primary/40" : "bg-surface-2")}>
                  <span className="w-5 text-center font-display font-bold text-muted">{i + 1}</span>
                  <span className={cn("grid h-10 w-10 place-items-center rounded-full font-display font-bold text-deep shadow-clay", r.color)}>{r.name[0]}</span>
                  <span className="flex-1 font-display font-semibold">{r.me ? t("you") : r.name}</span>
                  <span className="text-sm font-bold"><AnimatedNumber value={r.pts} /> <span className="font-normal text-muted">{t("points")}</span></span>
                </li>
              ))}
            </ol>
          </aside>
        </Item>
      </Stagger>
    </DashboardShell>
  );
}
