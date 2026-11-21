"use client";

import { useTranslations } from "next-intl";
import { QUESTIONS, FUTURE_GOAL_OTHER_KEY, type Answers } from "@/lib/onboarding";

function chips(t: ReturnType<typeof useTranslations>, key: string, v: string | string[] | undefined) {
  const list = Array.isArray(v) ? v : v ? [v] : [];
  return list.map((id) => t(`q.${key}.options.${id}` as never));
}

/** Short "your learning profile" built from the answers. Used on the finish screen and in the profile. */
export function LearningSummary({ answers }: { answers: Answers }) {
  const t = useTranslations("onboarding");
  const goal = answers.futureGoal === "other" ? String(answers[FUTURE_GOAL_OTHER_KEY] ?? "") : chips(t, "futureGoal", answers.futureGoal)[0];
  const rows: { label: string; items: string[]; tone?: string }[] = [
    { label: t("summary.reasons"), items: chips(t, "reasons", answers.reasons) },
    {
      label: t("summary.path"),
      items: [chips(t, "currentLevel", answers.currentLevel)[0], chips(t, "targetLevel", answers.targetLevel)[0]].filter(Boolean) as string[],
      tone: "path",
    },
    { label: t("summary.goal"), items: goal ? [goal] : [] },
    { label: t("summary.skills"), items: chips(t, "skills", answers.skills) },
    { label: t("summary.style"), items: chips(t, "learningStyle", answers.learningStyle) },
    { label: t("summary.time"), items: chips(t, "studyTime", answers.studyTime) },
    { label: t("summary.daily"), items: answers.dailyGoal ? [t("summary.minutes", { n: String(answers.dailyGoal) })] : [] },
  ].filter((r) => r.items.length);
  void QUESTIONS;
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {rows.map((r) => (
        <div key={r.label} className="rounded-2xl bg-surface-2 p-4">
          <dt className="font-display text-sm font-semibold text-muted">{r.label}</dt>
          <dd className="mt-2 flex flex-wrap items-center gap-1.5">
            {r.items.map((it, i) => (
              <span key={i} className="flex items-center gap-1.5">
                {r.tone === "path" && i === 1 && <span className="text-muted" aria-hidden>→</span>}
                <span data-grow className="rounded-full bg-primary/12 px-3 py-1 text-sm font-semibold text-primary">{it}</span>
              </span>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}
