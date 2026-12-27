import { useTranslations } from "next-intl";
import { Section } from "@/components/admin/common";

export interface Progress { total: number; submitted: number; submitRate: number | null; graded: number; averagePercent: number | null }

/** Submit percentage and average score: shown on the student's own profile and on the staff's student page. */
export function HomeworkProgressCard({ p }: { p: Progress }) {
  const t = useTranslations("hw.progress");
  return (
    <Section title={t("title")}>
      {p.total === 0 ? <p className="text-muted">{t("none")}</p> : (
        <dl className="grid grid-cols-3 gap-3 text-center" data-testid="hw-progress">
          <div className="rounded-2xl bg-surface-2 p-3"><dd className="font-display text-2xl font-bold">{p.submitRate === null ? "–" : `${p.submitRate}%`}</dd><dt className="text-xs text-muted">{t("submitRate", { done: p.submitted, total: p.total })}</dt></div>
          <div className="rounded-2xl bg-surface-2 p-3"><dd className="font-display text-2xl font-bold">{p.averagePercent === null ? "–" : `${p.averagePercent}%`}</dd><dt className="text-xs text-muted">{t("average")}</dt></div>
          <div className="rounded-2xl bg-surface-2 p-3"><dd className="font-display text-2xl font-bold">{p.graded}</dd><dt className="text-xs text-muted">{t("graded")}</dt></div>
        </dl>
      )}
    </Section>
  );
}
