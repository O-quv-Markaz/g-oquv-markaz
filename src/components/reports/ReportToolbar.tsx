import { RateNote } from "@/components/attendance/RateNote";
import { Download, FileSpreadsheet, Printer } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { SelectInput, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { PRESETS, type Preset } from "@/lib/report-core";

interface Props { kind: string; preset: Preset; from: string; to: string; group: string; teacher: string; groups: { id: string; name: string }[]; teachers: { id: string; name: string }[]; locale: string; isAdmin: boolean }

/** Server-rendered filter form (plain GET, works without JS) with the export / print buttons that carry the same filters. */
export async function ReportToolbar({ kind, preset, from, to, group, teacher, groups, teachers, locale, isAdmin }: Props) {
  const t = await getTranslations("rep");
  const q = new URLSearchParams({ report: kind, from, to, locale, ...(group ? { group } : {}), ...(teacher && isAdmin ? { teacher } : {}) });
  const link = (extra: string) => `/api/reports/export?${q.toString()}&${extra}`;
  const btn = "inline-flex items-center gap-2 rounded-2xl bg-surface px-4 py-2.5 font-display font-semibold shadow-soft transition-shadow hover:shadow-lift";
  return (
    <div className="mb-5 space-y-3" data-testid="report-toolbar">
      <form method="get" className="card flex flex-wrap items-end gap-3 p-4">
        <input type="hidden" name="tab" value={kind} />
        <label className="min-w-40 flex-1 basis-40"><span className="mb-1 block font-display text-sm font-semibold">{t("period")}</span>
          <SelectInput name="preset" defaultValue={preset} data-testid="f-preset">{PRESETS.map((p) => <option key={p} value={p}>{t(`preset_${p}`)}</option>)}</SelectInput></label>
        <label className="min-w-36 flex-1 basis-36"><span className="mb-1 block font-display text-sm font-semibold">{t("from")}</span><TextInput type="date" name="from" defaultValue={from} data-testid="f-from" /></label>
        <label className="min-w-36 flex-1 basis-36"><span className="mb-1 block font-display text-sm font-semibold">{t("to")}</span><TextInput type="date" name="to" defaultValue={to} data-testid="f-to" /></label>
        <label className="min-w-40 flex-1 basis-40"><span className="mb-1 block font-display text-sm font-semibold">{t("group")}</span>
          <SelectInput name="group" defaultValue={group} data-testid="f-group"><option value="">{t("allGroups")}</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</SelectInput></label>
        {isAdmin && <label className="min-w-40 flex-1 basis-40"><span className="mb-1 block font-display text-sm font-semibold">{t("teacher")}</span>
          <SelectInput name="teacher" defaultValue={teacher} data-testid="f-teacher"><option value="">{t("allTeachers")}</option>{teachers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</SelectInput></label>}
        <Button type="submit" data-testid="f-apply">{t("apply")}</Button>
      </form>
      <p className="text-sm text-muted">{t("customHint")}</p>
      {kind === "attendance" && <RateNote />}
      <div className="flex flex-wrap gap-2" data-testid="export-buttons">
        <a href={link("format=xlsx")} className={btn} data-testid="export-xlsx" download><FileSpreadsheet className="h-4 w-4 text-primary" aria-hidden />{t("exportExcel")}</a>
        <a href={link("format=csv")} className={btn} data-testid="export-csv" download><Download className="h-4 w-4 text-primary" aria-hidden />{t("exportCsv")}</a>
        <a href={`/${locale}/print/report?${q.toString()}`} target="_blank" rel="noopener" className={btn} data-testid="print-report"><Printer className="h-4 w-4 text-primary" aria-hidden />{t("print")}</a>
      </div>
    </div>
  );
}
