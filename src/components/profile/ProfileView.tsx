"use client";

import { Bell, Flame, Gauge, Trash2, Trophy, UsersRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { AnimatedNumber, Item, Stagger, TiltCard } from "@/components/ui/motion";
import { ComingSoon } from "@/components/ui/ComingSoon";
import type { Answers } from "@/lib/onboarding";
import { DetailsForm } from "./DetailsForm";
import { GoalsSection } from "./GoalsSection";
import { LeaderboardPrivacy } from "./LeaderboardPrivacy";
import { ProfileHeader } from "./ProfileHeader";
import { SecurityForm } from "./SecurityForm";
import type { ProfileData } from "./types";

/** One profile page for students, teachers and admins. Goals and stats are student-only. */
export function ProfileView({ initial, answers, level }: { initial: ProfileData; answers?: Answers; level?: string }) {
  const t = useTranslations("profile");
  const [data, setData] = useState(initial);
  const student = data.role === "STUDENT";

  const stats = [
    { Icon: Gauge, label: t("stats.level"), value: level && level !== "—" ? level : t("stats.unknownLevel"), tone: "bg-primary/12 text-primary" },
    { Icon: Trophy, label: t("stats.points"), num: data.points, tone: "bg-sun/30 text-[#9a6b00] dark:text-sun" },
    { Icon: Flame, label: t("stats.streak"), num: data.streakDays, suffix: "", tone: "bg-coral/20 text-coral" },
    { Icon: UsersRound, label: t("stats.group"), value: t("stats.noGroup"), tone: "bg-mint/20 text-[#058a68] dark:text-mint", small: true },
  ];

  return (
    <Stagger gap={0.06} className="space-y-5">
      <Item>
        <ProfileHeader
          name={data.fullName}
          role={t(`roles.${data.role}`)}
          avatarUrl={data.avatarUrl}
          coverUrl={data.coverUrl}
          onChange={(k, url) => setData((d) => ({ ...d, [k === "avatar" ? "avatarUrl" : "coverUrl"]: url }))}
        />
      </Item>

      {student && (
        <Item className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {stats.map(({ Icon, label, value, num, tone, small }) => (
            <TiltCard key={label} className="card p-5">
              <span className={`grid h-11 w-11 place-items-center rounded-2xl ${tone}`}><Icon className="h-6 w-6" /></span>
              <p className="mt-3 text-sm font-semibold text-muted">{label}</p>
              <p className={small ? "font-display text-base font-semibold leading-snug" : "font-display text-3xl font-bold"}>
                {num !== undefined ? <AnimatedNumber value={num} /> : value}
              </p>
            </TiltCard>
          ))}
        </Item>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[1.4fr_1fr]">
        <Item><DetailsForm data={data} onSaved={(d) => setData((s) => ({ ...s, ...d, avatarUrl: s.avatarUrl, coverUrl: s.coverUrl }))} /></Item>
        <div className="space-y-5">
          {student && answers && <Item><GoalsSection answers={answers} userName={data.fullName} /></Item>}
          {student && <Item><LeaderboardPrivacy initial={data.leaderboardVisible} /></Item>}
          <Item><SecurityForm /></Item>
          <Item>
            <div className="grid gap-3">
              {[{ Icon: Bell, label: t("soon.notifications") }, { Icon: Trash2, label: t("soon.delete") }].map(({ Icon, label }) => (
                <div key={label} aria-disabled className="card flex items-center gap-3 p-4 opacity-90">
                  <Icon className="h-5 w-5 text-muted" />
                  <span className="flex-1 font-display font-semibold">{label}</span>
                  <ComingSoon />
                </div>
              ))}
            </div>
          </Item>
        </div>
      </div>
    </Stagger>
  );
}
