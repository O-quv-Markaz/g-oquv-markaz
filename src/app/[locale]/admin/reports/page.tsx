import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { ReportSections } from "@/components/reports/ReportSections";
import { ReportToolbar } from "@/components/reports/ReportToolbar";
import { Link } from "@/i18n/navigation";
import { localizer } from "@/lib/export-scope";
import { getNow } from "@/lib/now";
import { PRESETS, REPORT_KINDS, normalizeRange, presetRange, type Preset, type ReportKind } from "@/lib/report-core";
import { buildReport, canReport, reportGroups } from "@/lib/report-db";
import { localizeSection } from "@/lib/report-format";
import { localDateKey } from "@/lib/schedule";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export default async function ReportsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const sp = await searchParams;
  const kinds = REPORT_KINDS.filter((k) => canReport(user, k)); // a teacher: no finance tab
  const kind = (kinds.includes(sp.tab as ReportKind) ? sp.tab : kinds[0]) as ReportKind;
  const now = getNow();
  const preset = (PRESETS as readonly string[]).includes(sp.preset ?? "") ? (sp.preset as Preset) : "thisMonth";
  const range = preset === "custom" ? normalizeRange(sp.from, sp.to, localDateKey(now)) : presetRange(preset, now);
  const [t, L, groups, teachers] = await Promise.all([
    getTranslations("rep"), localizer(locale), reportGroups(user, {}),
    user.role === "ADMIN" ? db.user.findMany({ where: { role: "TEACHER", status: { not: "ARCHIVED" } }, orderBy: { fullName: "asc" }, select: { id: true, fullName: true } }) : Promise.resolve([]),
  ]);
  const group = groups.some((g) => g.id === sp.group) ? sp.group! : "";
  const teacher = user.role === "ADMIN" && teachers.some((x) => x.id === sp.teacher) ? sp.teacher! : "";
  const result = await buildReport(user, kind, { ...range, groupId: group || undefined, teacherId: teacher || undefined }, now);
  const sections = (result?.sections ?? []).map((s) => localizeSection(s, L));
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <nav className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label={t("title")}>
        {kinds.map((k) => <Link key={k} role="tab" aria-selected={k === kind} href={`/admin/reports?tab=${k}&preset=${preset}&from=${range.from}&to=${range.to}${group ? `&group=${group}` : ""}${teacher ? `&teacher=${teacher}` : ""}` as never} data-testid={`tab-${k}`}
          className={cn("rounded-2xl px-5 py-2.5 font-display font-semibold transition-colors", k === kind ? "bg-primary text-white shadow-clay" : "bg-surface text-muted hover:text-ink")}>{t(`tabs.${k}`)}</Link>)}
      </nav>
      <ReportToolbar kind={kind} preset={preset} from={range.from} to={range.to} group={group} teacher={teacher} groups={groups.map((g) => ({ id: g.id, name: g.name }))} teachers={teachers.map((x) => ({ id: x.id, name: x.fullName }))} locale={locale} isAdmin={user.role === "ADMIN"} />
      {kind === "finance" && user.role === "ADMIN" && <Link href="/admin/accounting" className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-primary/10 px-4 py-3 font-display font-semibold text-primary hover:bg-primary/15" data-testid="accounting-link"><span>{(await getTranslations("acc.pnl"))("link")}</span><span aria-hidden>→</span></Link>}
      <ReportSections sections={sections} />
    </>
  );
}
