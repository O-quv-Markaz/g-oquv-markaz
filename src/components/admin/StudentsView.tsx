"use client";

import { ScrollFade } from "@/components/ui/ScrollFade";
import { Plus, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { Button } from "@/components/ui/Button";
import { ExportMenu } from "@/components/reports/ExportMenu";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { Link } from "@/i18n/navigation";
import { formatUzPhone } from "@/lib/phone";
import { formatDay } from "@/lib/weekday";
import { useLocale } from "next-intl";
import { LEVELS } from "@/lib/validation-admin";
import { ClearFilters, EmptyState, FilterSelect, LevelBadge, PageHeader, Pagination, SearchBox, StatusBadge, useUrlFilters } from "./common";
import { StudentFormModal, type GroupOption } from "./StudentFormModal";
import { cn } from "@/lib/utils";

export interface StudentRow { id: string; fullName: string; phone: string; avatarUrl: string | null; status: string; createdAt: string; groups: { id: string; name: string; level: string | null }[] }

export function StudentsView({ rows, total, page, pages, groups, isAdmin, filtered }: { rows: StudentRow[]; total: number; page: number; pages: number; groups: GroupOption[]; isAdmin: boolean; filtered: boolean }) {
  const t = useTranslations("admin.studentsPage");
  const ts = useTranslations("status");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const { params, set, pending } = useUrlFilters();
  const noGroup = params.get("nogroup") === "1";

  const add = isAdmin ? <Button type="button" onClick={() => setOpen(true)} data-testid="add-student"><Plus className="h-5 w-5" />{t("add")}</Button> : null;
  const soon = (Icon: typeof Upload, label: string) => (
    <button type="button" disabled aria-disabled className="flex items-center gap-2 rounded-2xl bg-surface px-4 py-2.5 font-display font-semibold opacity-80 shadow-soft"><Icon className="h-4 w-4" />{label}<ComingSoon /></button>
  );
  const groupChips = (r: StudentRow) =>
    r.groups.length ? (
      <span className="flex flex-wrap gap-1">{r.groups.map((g) => <span key={g.id} data-grow className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-xs font-semibold ring-1 ring-line">{g.name}<LevelBadge level={g.level} /></span>)}</span>
    ) : <span data-grow className="rounded-full bg-coral/20 px-2.5 py-0.5 text-xs font-bold text-[#b24a22] dark:text-coral">{t("noGroupYet")}</span>;

  return (
    <>
      <PageHeader title={t("title")} subtitle={isAdmin ? t("subtitleAdmin") : t("subtitleTeacher")} actions={add} />
      <div className="mb-4 flex flex-wrap gap-2">{isAdmin && soon(Upload, t("import"))}<ExportMenu kind="students" /></div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBox placeholder={t("search")} />
        <FilterSelect param="group" label={t("allGroups")} options={[{ value: "", label: t("allGroups") }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} />
        <FilterSelect param="level" label={t("level")} options={[{ value: "", label: t("allLevels") }, ...LEVELS.map((l) => ({ value: l, label: l }))]} />
        {isAdmin && <FilterSelect param="status" label={t("status")} options={[{ value: "", label: t("allStatuses") }, ...(["ACTIVE", "INACTIVE", "ARCHIVED"] as const).map((s) => ({ value: s, label: ts(s) }))]} />}
        <FilterSelect param="sort" label={t("sort")} options={[{ value: "", label: t("sortName") }, { value: "-name", label: t("sortNameDesc") }, { value: "new", label: t("sortNew") }, { value: "old", label: t("sortOld") }]} />
        <button type="button" aria-pressed={noGroup} onClick={() => set({ nogroup: noGroup ? undefined : "1" })} className={cn("rounded-2xl px-4 py-3 font-display text-sm font-semibold shadow-soft transition-colors", noGroup ? "bg-coral text-white shadow-clay" : "bg-surface")}>{t("noGroupOnly")}</button>
        <ClearFilters />
      </div>

      <div className={pending ? "opacity-60 transition-opacity" : "transition-opacity"}>
        {rows.length === 0 ? (
          <EmptyState title={t("emptyTitle")} text={filtered ? t("emptyText") : isAdmin ? t("emptyText") : t("emptyTeacher")} action={isAdmin && !filtered ? add : undefined} />
        ) : (
          <>
            <ul className="space-y-3 md:hidden">
              {rows.map((r) => (
                <li key={r.id}>
                  <Link href={`/admin/students/${r.id}`} className="card block p-4 transition-shadow hover:shadow-lift" data-testid="student-card">
                    <div className="flex items-center gap-3">
                      <UserAvatar name={r.fullName} url={r.avatarUrl} size={48} />
                      <div className="min-w-0 flex-1"><p className="truncate font-display text-lg font-semibold">{r.fullName}</p><p className="text-sm text-muted">{formatUzPhone(r.phone)}</p></div>
                      <StatusBadge status={r.status} />
                    </div>
                    <div className="mt-3">{groupChips(r)}</div>
                  </Link>
                </li>
              ))}
            </ul>
            <ScrollFade className="card hidden overflow-hidden md:block">
              <table className="w-full min-w-[640px] text-left">
                <thead className="bg-surface-2 font-display text-sm text-muted"><tr><th className="px-5 py-3">{t("name")}</th><th className="px-3 py-3">{t("phone")}</th><th className="px-3 py-3">{t("groups")}</th><th className="px-3 py-3">{t("status")}</th><th className="px-5 py-3">{t("joined")}</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-t border-line/70 transition-colors hover:bg-primary/5" data-testid="student-row">
                      <td className="px-5 py-3"><Link href={`/admin/students/${r.id}`} className="flex items-center gap-3 font-display font-semibold"><UserAvatar name={r.fullName} url={r.avatarUrl} size={38} />{r.fullName}</Link></td>
                      <td className="whitespace-nowrap px-3 py-3 text-muted">{formatUzPhone(r.phone)}</td>
                      <td className="px-3 py-3">{groupChips(r)}</td>
                      <td className="px-3 py-3"><StatusBadge status={r.status} /></td>
                      <td className="px-5 py-3 text-sm text-muted">{formatDay(locale, r.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollFade>
            <Pagination page={page} pages={pages} total={total} />
          </>
        )}
      </div>
      {isAdmin && <StudentFormModal open={open} onClose={() => setOpen(false)} groups={groups} />}
    </>
  );
}
