"use client";

import { ScrollFade } from "@/components/ui/ScrollFade";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { Button } from "@/components/ui/Button";
import { Link } from "@/i18n/navigation";
import { ExportMenu } from "@/components/reports/ExportMenu";
import { formatUzPhone } from "@/lib/phone";
import { ClearFilters, EmptyState, FilterSelect, PageHeader, SearchBox, StatusBadge, useUrlFilters } from "./common";
import { TeacherFormModal } from "./TeacherFormModal";

export interface TeacherRow { id: string; fullName: string; phone: string; avatarUrl: string | null; status: string; groups: number; students: number }

export function TeachersView({ rows, filtered }: { rows: TeacherRow[]; filtered: boolean }) {
  const t = useTranslations("admin.teachersPage");
  const ts = useTranslations("status");
  const [open, setOpen] = useState(false);
  const { pending } = useUrlFilters();
  const add = <Button type="button" onClick={() => setOpen(true)} data-testid="add-teacher"><Plus className="h-5 w-5" />{t("add")}</Button>;

  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} actions={<div className="flex flex-wrap gap-2">{add}<ExportMenu kind="teachers" /></div>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBox placeholder={t("search")} />
        <FilterSelect param="status" label={t("status")} options={[{ value: "", label: t("allStatuses") }, ...(["ACTIVE", "INACTIVE", "ARCHIVED"] as const).map((s) => ({ value: s, label: ts(s) }))]} />
        <ClearFilters />
      </div>

      <div className={pending ? "opacity-60 transition-opacity" : "transition-opacity"}>
        {rows.length === 0 ? (
          <EmptyState title={filtered ? t("noMatch") : t("emptyTitle")} text={filtered ? undefined : t("emptyText")} action={filtered ? undefined : add} />
        ) : (
          <>
            {/* mobile: cards */}
            <ul className="space-y-3 md:hidden">
              {rows.map((r) => (
                <li key={r.id}>
                  <Link href={`/admin/teachers/${r.id}`} className="card flex items-center gap-4 p-4 transition-shadow hover:shadow-lift">
                    <UserAvatar name={r.fullName} url={r.avatarUrl} size={52} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-lg font-semibold">{r.fullName}</p>
                      <p className="text-sm text-muted">{formatUzPhone(r.phone)}</p>
                      <p className="mt-1 text-sm text-muted">{t("groups")}: <b className="text-ink">{r.groups}</b> · {t("students")}: <b className="text-ink">{r.students}</b></p>
                    </div>
                    <StatusBadge status={r.status} />
                  </Link>
                </li>
              ))}
            </ul>
            {/* desktop: table */}
            <ScrollFade className="card hidden overflow-hidden md:block">
              <table className="w-full min-w-[640px] text-left">
                <thead className="bg-surface-2 font-display text-sm text-muted">
                  <tr><th className="px-5 py-3">{t("name")}</th><th className="px-3 py-3">{t("phone")}</th><th className="px-3 py-3 text-center">{t("groups")}</th><th className="px-3 py-3 text-center">{t("students")}</th><th className="px-5 py-3">{t("status")}</th></tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-t border-line/70 transition-colors hover:bg-primary/5">
                      <td className="px-5 py-3"><Link href={`/admin/teachers/${r.id}`} className="flex items-center gap-3 font-display font-semibold"><UserAvatar name={r.fullName} url={r.avatarUrl} size={40} />{r.fullName}</Link></td>
                      <td className="whitespace-nowrap px-3 py-3 text-muted">{formatUzPhone(r.phone)}</td>
                      <td className="px-3 py-3 text-center font-semibold">{r.groups}</td>
                      <td className="px-3 py-3 text-center font-semibold">{r.students}</td>
                      <td className="px-5 py-3"><StatusBadge status={r.status} label={ts(r.status as never)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollFade>
          </>
        )}
      </div>
      <TeacherFormModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}
