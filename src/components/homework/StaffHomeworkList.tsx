"use client";

import { Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ClearFilters, EmptyState, FilterSelect, PageHeader, SearchBox } from "@/components/admin/common";
import { HwBadge } from "@/components/homework/shared";
import { Button } from "@/components/ui/Button";
import { Link } from "@/i18n/navigation";
import { formatDateTime, submitRate } from "@/lib/homework-core";
import { cn } from "@/lib/utils";

export interface StaffItem { id: string; title: string; status: string; groupId: string; groupName: string; teacherName: string | null; dueAt: string | null; students: number; submitted: number; toReview: number; graded: number }
export interface StaffStats { weekAssigned: number; weekSubmitRate: number | null; toReview: number; activeAssignments: number }

function Stat({ label, value, tone }: { label: string; value: string | number; tone?: string }) {
  return <div className="card p-4"><p className="text-sm text-muted">{label}</p><p className={cn("mt-1 font-display text-3xl font-bold", tone)}>{value}</p></div>;
}

/** Teacher/admin list: stats on top, filters (group, teacher for admin, status, search), a table on desktop and cards on a phone. */
export function StaffHomeworkList({ rows, stats, groups, teachers, filtered, isAdmin }: {
  rows: StaffItem[]; stats: StaffStats; groups: { id: string; name: string }[]; teachers: { id: string; name: string }[]; filtered: boolean; isAdmin: boolean;
}) {
  const t = useTranslations("hw.staff");
  const th = useTranslations("hw");
  const locale = useLocale();
  const add = <Link href={"/admin/homework/new" as never}><Button type="button" data-testid="hw-new"><Plus className="h-5 w-5" />{t("add")}</Button></Link>;
  const due = (d: string | null) => (d ? formatDateTime(locale, d) : th("due.none"));
  const rate = (r: StaffItem) => { const p = submitRate(r.submitted, r.students); return p === null ? "–" : `${p}%`; };
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} actions={add} />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="hw-stats">
        <Stat label={t("stats.weekAssigned")} value={stats.weekAssigned} />
        <Stat label={t("stats.weekRate")} value={stats.weekSubmitRate === null ? "–" : `${stats.weekSubmitRate}%`} />
        <Stat label={t("stats.toReview")} value={stats.toReview} tone={stats.toReview > 0 ? "text-coral" : undefined} />
        <Stat label={t("stats.active")} value={stats.activeAssignments} />
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBox placeholder={t("search")} />
        <FilterSelect param="status" label={t("status")} options={[{ value: "", label: t("allStatuses") }, ...["DRAFT", "PUBLISHED", "CLOSED"].map((s) => ({ value: s, label: th(`astatus.${s}` as never) }))]} />
        <FilterSelect param="groupId" label={t("group")} options={[{ value: "", label: t("allGroups") }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} />
        {isAdmin && <FilterSelect param="teacherId" label={t("teacher")} options={[{ value: "", label: t("allTeachers") }, ...teachers.map((x) => ({ value: x.id, label: x.name }))]} />}
        {filtered && <ClearFilters />}
      </div>
      {rows.length === 0 ? <EmptyState title={filtered ? t("noMatch") : t("empty")} text={t("emptyText")} action={add} mood="happy" /> : (
        <>
          <div className="card hidden overflow-x-auto md:block" data-testid="hw-table">
            <table className="w-full min-w-[760px] text-left">
              <thead><tr className="border-b border-line text-sm text-muted"><th className="p-4">{t("col.task")}</th><th className="p-4">{t("col.due")}</th><th className="p-4">{t("col.submitted")}</th><th className="p-4">{t("col.toReview")}</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-line/60 last:border-0" data-testid="hw-row">
                    <td className="p-4">
                      <Link href={`/admin/homework/${r.id}` as never} className="font-display font-semibold hover:text-primary">{r.title}</Link>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted"><HwBadge kind="astatus" value={r.status} /><span>{r.groupName}</span>{isAdmin && r.teacherName && <span>· {r.teacherName}</span>}</div>
                    </td>
                    <td className="p-4 text-sm">{due(r.dueAt)}</td>
                    <td className="p-4 font-semibold">{r.submitted} / {r.students} <span className="text-sm font-normal text-muted">({rate(r)})</span></td>
                    <td className="p-4">{r.toReview > 0 ? <span className="rounded-full bg-coral/20 px-3 py-1 text-sm font-bold text-[#b24a22] dark:text-coral" data-testid="hw-unreviewed">{r.toReview}</span> : <span className="text-muted">0</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="grid gap-3 md:hidden" data-testid="hw-cards">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/admin/homework/${r.id}` as never} className="card block p-4">
                  <div className="flex items-start justify-between gap-2"><h2 className="font-display text-lg font-semibold">{r.title}</h2>{r.toReview > 0 && <span className="shrink-0 rounded-full bg-coral/20 px-3 py-1 text-sm font-bold text-[#b24a22] dark:text-coral">{r.toReview}</span>}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted"><HwBadge kind="astatus" value={r.status} /><span>{r.groupName}</span></div>
                  <p className="mt-2 text-sm text-muted">{due(r.dueAt)} · {r.submitted} / {r.students} ({rate(r)})</p>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
