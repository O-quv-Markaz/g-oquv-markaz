import { getTranslations } from "next-intl/server";
import { EmptyState, Section } from "@/components/admin/common";
import { ProgressBar } from "@/components/ui/motion";
import { ScrollFade } from "@/components/ui/ScrollFade";
import { Link } from "@/i18n/navigation";
import type { groupLearning } from "@/lib/learn-views";
import { formatDay } from "@/lib/weekday";

/** Group detail → Learning: the courses shared with the group and a students x units progress table. */
export async function GroupLearning({ data, locale }: { data: Awaited<ReturnType<typeof groupLearning>>; locale: string }) {
  const t = await getTranslations("lrn.grp");
  if (data.courses.length === 0) return <EmptyState compact title={t("none")} text={t("noneText")} mood="happy" />;
  return (
    <div className="space-y-5" data-testid="group-learning">
      {data.courses.map((c) => {
        const avg = c.students.length ? Math.round(c.students.reduce((x, s) => x + s.percent, 0) / c.students.length) : 0;
        return (
          <Section key={c.id} title={`${c.title}${c.level ? ` · ${c.level}` : ""}`} action={<Link href={`/admin/courses/${c.id}`} className="font-display text-sm font-semibold text-primary hover:underline">{t("openCourse")}</Link>}>
            <div className="mb-4 flex flex-wrap items-center gap-3"><span className="font-display font-semibold">{t("overall")}</span><div className="min-w-40 flex-1"><ProgressBar value={avg} color="rgb(var(--mint))" /></div><span className="font-display font-bold" data-testid="group-avg">{avg}%</span></div>
            <ScrollFade>
              <table className="w-full min-w-[520px] text-left" data-testid="progress-table">
                <thead className="font-display text-sm text-muted"><tr><th className="py-2 pr-3">{t("students")}</th>{c.units.map((u, i) => <th key={u.id} className="px-2 py-2 text-center" title={u.title}>{t("unit", { n: i + 1 })}</th>)}<th className="px-3 py-2 text-right">{t("overall")}</th><th className="px-3 py-2">{t("lastActive")}</th></tr></thead>
                <tbody>{c.students.map((s) => (
                  <tr key={s.studentId} className="border-t border-line/60" data-testid="progress-row">
                    <td className="py-2.5 pr-3 font-semibold"><Link href={`/admin/students/${s.studentId}`} className="hover:text-primary">{s.name}</Link></td>
                    {s.units.map((p, i) => <td key={i} className="px-2 py-2.5 text-center text-sm font-semibold"><span className={p === 100 ? "text-[#058a68] dark:text-mint" : p === 0 ? "text-muted" : ""}>{p}%</span></td>)}
                    <td className="px-3 py-2.5 text-right font-display font-bold" data-testid="student-percent">{s.percent}%</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-sm text-muted">{s.lastActive ? formatDay(locale, s.lastActive) : t("never")}</td>
                  </tr>))}</tbody>
              </table>
            </ScrollFade>
          </Section>
        );
      })}
    </div>
  );
}
