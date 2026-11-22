"use client";

import { Archive, ArchiveRestore, Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { deleteMaterialAction, setMaterialStatusAction } from "@/app/actions/content";
import { ClearFilters, ConfirmDialog, EmptyState, FilterSelect, PageHeader, Pagination, SearchBox } from "@/components/admin/common";
import { Button } from "@/components/ui/Button";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { ScrollFade } from "@/components/ui/ScrollFade";
import { Link, useRouter } from "@/i18n/navigation";
import { CONTENT_LANGUAGES, CONTENT_LEVELS, MATERIAL_CATEGORIES, MATERIAL_SKILLS, MATERIAL_TYPES } from "@/lib/learn-core";
import { cn } from "@/lib/utils";
import { MaterialCover } from "./bits";
import type { LibraryRow } from "./LibraryView";

export interface StaffMaterialRow extends LibraryRow { status: string; visibility: string; downloadCount: number; createdById: string; groups: { id: string; name: string }[] }
const tone: Record<string, string> = { PUBLISHED: "bg-mint/20 text-[#058a68] dark:text-mint", DRAFT: "bg-sun/30 text-[#8a6100] dark:text-sun", ARCHIVED: "bg-line text-muted" };

/** Admin / teacher "Materials": filters, search, status actions (archive, restore, delete with confirmation), link to the edit form. */
export function MaterialsView({ rows, total, page, pages, groups, userId, isAdmin, filtered }: { rows: StaffMaterialRow[]; total: number; page: number; pages: number; groups: { id: string; name: string }[]; userId: string; isAdmin: boolean; filtered: boolean }) {
  const t = useTranslations("lrn");
  const tm = useTranslations("lrn.mat");
  const router = useRouter();
  const [del, setDel] = useState<StaffMaterialRow | null>(null);
  const opts = (key: string, list: readonly string[], ns: string) => [{ value: "", label: `${key}: ${t("any")}` }, ...list.map((v) => ({ value: v, label: t(`${ns}.${v}` as never) }))];
  const canEdit = (r: StaffMaterialRow) => isAdmin || r.createdById === userId;
  async function status(r: StaffMaterialRow, s: "PUBLISHED" | "ARCHIVED") {
    const res = await setMaterialStatusAction(r.id, s);
    if (res.ok) { toast.success(tm("form.statusDone")); router.refresh(); } else toast.error(t("any"));
  }
  const visible = (r: StaffMaterialRow) => (r.visibility === "ALL" ? t("vis.ALL") : r.groups.length ? r.groups.map((g) => g.name).join(", ") : tm("form.none"));
  const actions = (r: StaffMaterialRow) => canEdit(r) && (
    <div className="flex items-center gap-1">
      <Link href={`/admin/materials/${r.id}`} aria-label={tm("edit")} title={tm("edit")} data-testid="edit-material" className="grid h-9 w-9 place-items-center rounded-xl text-primary hover:bg-primary/10"><Pencil className="h-4 w-4" /></Link>
      {r.status === "ARCHIVED" ? <button type="button" onClick={() => void status(r, "PUBLISHED")} aria-label={tm("form.restore")} title={tm("form.restore")} className="grid h-9 w-9 place-items-center rounded-xl text-primary hover:bg-primary/10"><ArchiveRestore className="h-4 w-4" /></button>
        : <button type="button" onClick={() => void status(r, "ARCHIVED")} aria-label={tm("form.archive")} title={tm("form.archive")} data-testid="archive-material" className="grid h-9 w-9 place-items-center rounded-xl text-muted hover:bg-line/60"><Archive className="h-4 w-4" /></button>}
      <button type="button" onClick={() => setDel(r)} aria-label={tm("form.delete")} title={tm("form.delete")} data-testid="delete-material" className="grid h-9 w-9 place-items-center rounded-xl text-pink hover:bg-pink/10"><Trash2 className="h-4 w-4" /></button>
    </div>
  );
  const add = <Link href="/admin/materials/new" data-testid="add-material"><Button type="button"><Plus className="h-5 w-5" />{tm("add")}</Button></Link>;
  return (
    <>
      <PageHeader title={tm("title")} subtitle={tm("subtitle")} actions={add} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBox placeholder={t("lib.search")} />
        <FilterSelect param="type" label={t("lib.type")} options={opts(t("lib.type"), MATERIAL_TYPES, "type")} />
        <FilterSelect param="category" label={t("lib.category")} options={opts(t("lib.category"), MATERIAL_CATEGORIES, "cat")} />
        <FilterSelect param="skill" label={t("lib.skill")} options={opts(t("lib.skill"), MATERIAL_SKILLS, "skill")} />
        <FilterSelect param="level" label={t("lib.level")} options={[{ value: "", label: `${t("lib.level")}: ${t("any")}` }, ...CONTENT_LEVELS.map((l) => ({ value: l, label: l }))]} />
        <FilterSelect param="language" label={t("lib.language")} options={opts(t("lib.language"), CONTENT_LANGUAGES, "lang")} />
        <FilterSelect param="status" label={tm("filters.status")} options={[{ value: "", label: tm("filters.allStatuses") }, ...(["PUBLISHED", "DRAFT", "ARCHIVED"] as const).map((s) => ({ value: s, label: t(`st.${s}`) }))]} />
        <FilterSelect param="group" label={tm("filters.group")} options={[{ value: "", label: tm("filters.allGroups") }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} />
        <ClearFilters />
      </div>
      {rows.length === 0 ? <EmptyState title={filtered ? tm("noMatch") : tm("empty")} text={filtered ? undefined : tm("emptyText")} action={filtered ? undefined : add} mood="happy" /> : (
        <>
          <ul className="space-y-3 md:hidden" data-testid="materials-cards">
            {rows.map((r) => (
              <li key={r.id} className="card flex gap-3 overflow-hidden p-3" data-testid="material-row">
                <div className="h-20 w-20 shrink-0 overflow-hidden rounded-2xl"><MaterialCover type={r.type} coverPath={r.coverPath} size={44} /></div>
                <div className="min-w-0 flex-1"><p className="truncate font-display font-semibold">{r.title}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-bold"><span data-grow className={cn("rounded-full px-2 py-0.5", tone[r.status])}>{t(`st.${r.status}` as never)}</span><span className="text-muted">{t(`type.${r.type}` as never)}{r.level ? ` · ${r.level}` : ""}</span></p>
                  <p className="mt-1 truncate text-sm text-muted">{visible(r)}</p><div className="mt-1 flex items-center justify-between"><span className="text-xs text-muted">{tm("form.views", { n: r.viewCount, m: r.downloadCount })}</span>{actions(r)}</div></div>
              </li>
            ))}
          </ul>
          <ScrollFade className="card hidden overflow-hidden md:block">
            <table className="w-full min-w-[820px] text-left" data-testid="materials-table">
              <thead className="bg-surface-2 font-display text-sm text-muted"><tr><th className="px-4 py-3">{tm("cols.title")}</th><th className="px-3 py-3">{tm("cols.type")}</th><th className="px-3 py-3">{tm("cols.level")}</th><th className="px-3 py-3">{tm("cols.status")}</th><th className="px-3 py-3">{tm("cols.visible")}</th><th className="px-3 py-3">{tm("cols.stats")}</th><th className="px-3 py-3" /></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id} className="border-t border-line/60" data-testid="material-row">
                  <td className="px-4 py-3"><div className="flex items-center gap-3"><div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl"><MaterialCover type={r.type} coverPath={r.coverPath} size={30} /></div><div className="min-w-0"><p className="max-w-64 truncate font-display font-semibold">{r.title}</p>{r.createdById === userId && <span className="text-xs font-bold text-primary">{tm("mine")}</span>}</div></div></td>
                  <td className="px-3 py-3 text-sm">{t(`type.${r.type}` as never)}</td><td className="px-3 py-3 text-sm">{r.level ?? "—"}</td>
                  <td className="px-3 py-3"><span data-grow className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", tone[r.status])}>{t(`st.${r.status}` as never)}</span></td>
                  <td className="max-w-48 truncate px-3 py-3 text-sm text-muted" title={visible(r)}>{visible(r)}</td><td className="whitespace-nowrap px-3 py-3 text-sm">{r.viewCount} / {r.downloadCount}</td><td className="px-3 py-3 text-right">{actions(r)}</td>
                </tr>))}</tbody>
            </table>
          </ScrollFade>
          <Pagination page={page} pages={pages} total={total} />
        </>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-2 text-sm text-muted" data-testid="materials-soon">
        {(["bulk", "video", "history", "favorites"] as const).map((k) => <span key={k} aria-disabled className="flex items-center gap-1.5 rounded-full bg-surface px-3 py-1 shadow-soft">{tm(`soon.${k}`)}<ComingSoon /></span>)}
      </div>
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} title={tm("form.deleteTitle")} text={tm("form.deleteText")} confirmLabel={tm("form.delete")} danger
        onConfirm={async () => { if (!del) return; const r = await deleteMaterialAction(del.id); setDel(null); if (r.ok) { toast.success(tm("form.deleted")); router.refresh(); } }} />
    </>
  );
}
