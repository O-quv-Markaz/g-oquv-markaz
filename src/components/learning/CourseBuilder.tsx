"use client";

import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, GripVertical, Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { addLessonAction, addUnitAction, deleteLessonAction, deleteUnitAction, duplicateLessonAction, renameUnitAction, reorderLessonsAction, reorderUnitsAction, setLessonStatusAction } from "@/app/actions/content";
import { ConfirmDialog, EmptyState, Section } from "@/components/admin/common";
import { TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export interface BuilderUnit { id: string; title: string; lessons: { id: string; title: string; status: string; estimatedMinutes: number }[] }
type Drag = { kind: "unit"; id: string } | { kind: "lesson"; unitId: string; id: string } | null;
const move = <T,>(list: T[], from: number, to: number) => { const a = [...list]; const [x] = a.splice(from, 1); a.splice(to, 0, x!); return a; };

/** Units and lessons of a course: add, rename, duplicate, delete (confirmed), publish toggle, reorder by drag and drop or the up / down buttons. */
export function CourseBuilder({ courseId, units: initial }: { courseId: string; units: BuilderUnit[] }) {
  const t = useTranslations("lrn.crs.build");
  const tl = useTranslations("lrn");
  const err = useErrorText();
  const router = useRouter();
  const [units, setUnits] = useState(initial);
  const [drag, setDrag] = useState<Drag>(null);
  const [newUnit, setNewUnit] = useState("");
  const [newLesson, setNewLesson] = useState<Record<string, string>>({});
  const [rename, setRename] = useState<{ id: string; title: string } | null>(null);
  const [delUnit, setDelUnit] = useState<BuilderUnit | null>(null);
  const [delLesson, setDelLesson] = useState<{ id: string; title: string } | null>(null);
  useEffect(() => setUnits(initial), [initial]);

  const done = (r: { ok: boolean; errors?: Record<string, string> }, msg?: string) => { if (r.ok) { if (msg) toast.success(msg); router.refresh(); } else toast.error(err(Object.values(r.errors ?? {})[0]) ?? "!"); };
  async function reorderUnits(next: BuilderUnit[]) { setUnits(next); done(await reorderUnitsAction(courseId, next.map((u) => u.id))); }
  async function reorderLessons(unitId: string, lessons: BuilderUnit["lessons"]) { setUnits((us) => us.map((u) => (u.id === unitId ? { ...u, lessons } : u))); done(await reorderLessonsAction(unitId, lessons.map((l) => l.id))); }

  const btn = "grid h-9 w-9 place-items-center rounded-xl text-muted transition-colors hover:bg-primary/10 hover:text-primary disabled:opacity-30 disabled:hover:bg-transparent";
  return (
    <Section title={t("units")}>
      <div className="space-y-4" data-testid="builder">
        {units.length === 0 && <EmptyState compact title={t("noUnits")} mood="happy" />}
        {units.map((u, ui) => (
          <section key={u.id} data-testid="unit-block" className={cn("rounded-3xl bg-surface-2 p-3 ring-1 ring-line sm:p-4", drag?.kind === "unit" && drag.id === u.id && "opacity-50")}
            onDragOver={(e) => { if (drag?.kind === "unit") e.preventDefault(); }}
            onDrop={() => { if (drag?.kind === "unit" && drag.id !== u.id) void reorderUnits(move(units, units.findIndex((x) => x.id === drag.id), ui)); setDrag(null); }}>
            <header className="flex flex-wrap items-center gap-2">
              <span draggable onDragStart={() => setDrag({ kind: "unit", id: u.id })} onDragEnd={() => setDrag(null)} title={t("drag")} aria-label={t("drag")} className="grid h-9 w-7 cursor-grab place-items-center text-muted"><GripVertical className="h-5 w-5" /></span>
              {rename?.id === u.id ? (
                <form className="flex min-w-0 flex-1 gap-2" onSubmit={async (e) => { e.preventDefault(); done(await renameUnitAction(u.id, rename.title), t("saved")); setRename(null); }}>
                  <TextInput value={rename.title} onChange={(e) => setRename({ id: u.id, title: e.target.value })} autoFocus aria-label={t("unitTitle")} className="!py-2" data-testid="rename-unit-input" /><Button type="submit" className="!px-4 !py-2">{t("rename")}</Button>
                </form>
              ) : <h3 className="min-w-0 flex-1 truncate font-display text-lg font-bold" data-testid="unit-title"><span className="mr-2 text-sm font-semibold text-muted">{t("unitN", { n: ui + 1 })}</span>{u.title}</h3>}
              <button type="button" className={btn} disabled={ui === 0} onClick={() => void reorderUnits(move(units, ui, ui - 1))} aria-label={t("up")} title={t("up")} data-testid="unit-up"><ArrowUp className="h-4 w-4" /></button>
              <button type="button" className={btn} disabled={ui === units.length - 1} onClick={() => void reorderUnits(move(units, ui, ui + 1))} aria-label={t("down")} title={t("down")} data-testid="unit-down"><ArrowDown className="h-4 w-4" /></button>
              <button type="button" className={btn} onClick={() => setRename({ id: u.id, title: u.title })} aria-label={t("rename")} title={t("rename")}><Pencil className="h-4 w-4" /></button>
              <button type="button" className={cn(btn, "hover:!bg-pink/10 hover:!text-pink")} onClick={() => setDelUnit(u)} aria-label={t("delete")} title={t("delete")} data-testid="delete-unit"><Trash2 className="h-4 w-4" /></button>
            </header>
            <ul className="mt-3 space-y-2">
              {u.lessons.length === 0 && <li className="px-2 py-2 text-sm text-muted">{t("noLessons")}</li>}
              {u.lessons.map((l, li) => (
                <li key={l.id} data-testid="lesson-row" draggable onDragStart={(e) => { e.stopPropagation(); setDrag({ kind: "lesson", unitId: u.id, id: l.id }); }} onDragEnd={() => setDrag(null)}
                  onDragOver={(e) => { if (drag?.kind === "lesson" && drag.unitId === u.id) { e.preventDefault(); e.stopPropagation(); } }}
                  onDrop={(e) => { e.stopPropagation(); if (drag?.kind === "lesson" && drag.unitId === u.id && drag.id !== l.id) void reorderLessons(u.id, move(u.lessons, u.lessons.findIndex((x) => x.id === drag.id), li)); setDrag(null); }}
                  className={cn("flex flex-wrap items-center gap-2 rounded-2xl bg-surface px-3 py-2 shadow-soft", drag?.kind === "lesson" && drag.id === l.id && "opacity-50")}>
                  <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted" aria-hidden />
                  <Link href={`/admin/courses/${courseId}/lessons/${l.id}`} className="min-w-0 flex-1" data-testid="lesson-edit-link"><span className="block truncate font-display font-semibold">{l.title}</span><span className="text-xs text-muted">{t("lessonN", { n: li + 1 })} · {t("minutes", { n: l.estimatedMinutes })}</span></Link>
                  <span data-grow className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", l.status === "PUBLISHED" ? "bg-mint/20 text-[#058a68] dark:text-mint" : "bg-sun/30 text-[#8a6100] dark:text-sun")} data-testid="lesson-status">{tl(`st.${l.status}` as never)}</span>
                  <button type="button" className={btn} onClick={async () => done(await setLessonStatusAction(l.id, l.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED"))} aria-label={l.status === "PUBLISHED" ? t("unpublishLesson") : t("publishLesson")} title={l.status === "PUBLISHED" ? t("unpublishLesson") : t("publishLesson")} data-testid="toggle-lesson">{l.status === "PUBLISHED" ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                  <button type="button" className={btn} disabled={li === 0} onClick={() => void reorderLessons(u.id, move(u.lessons, li, li - 1))} aria-label={t("up")} title={t("up")} data-testid="lesson-up"><ArrowUp className="h-4 w-4" /></button>
                  <button type="button" className={btn} disabled={li === u.lessons.length - 1} onClick={() => void reorderLessons(u.id, move(u.lessons, li, li + 1))} aria-label={t("down")} title={t("down")} data-testid="lesson-down"><ArrowDown className="h-4 w-4" /></button>
                  <button type="button" className={btn} onClick={async () => done(await duplicateLessonAction(l.id), t("added"))} aria-label={t("duplicate")} title={t("duplicate")} data-testid="duplicate-lesson"><Copy className="h-4 w-4" /></button>
                  <button type="button" className={cn(btn, "hover:!bg-pink/10 hover:!text-pink")} onClick={() => setDelLesson({ id: l.id, title: l.title })} aria-label={t("delete")} title={t("delete")} data-testid="delete-lesson"><Trash2 className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
            <form className="mt-3 flex gap-2" onSubmit={async (e) => { e.preventDefault(); const title = newLesson[u.id] ?? ""; const r = await addLessonAction(u.id, title); if (r.ok) setNewLesson((s) => ({ ...s, [u.id]: "" })); done(r, t("added")); }}>
              <TextInput value={newLesson[u.id] ?? ""} onChange={(e) => setNewLesson((s) => ({ ...s, [u.id]: e.target.value }))} placeholder={t("lessonTitle")} aria-label={t("lessonTitle")} className="!py-2.5" data-testid="new-lesson-title" />
              <Button type="submit" variant="ghost" className="shrink-0 !px-4 !py-2.5" data-testid="add-lesson"><Plus className="h-4 w-4" />{t("addLesson")}</Button>
            </form>
          </section>
        ))}
        <form className="flex flex-wrap gap-2" onSubmit={async (e) => { e.preventDefault(); const r = await addUnitAction(courseId, newUnit); if (r.ok) setNewUnit(""); done(r, t("added")); }}>
          <div className="min-w-48 flex-1"><TextInput value={newUnit} onChange={(e) => setNewUnit(e.target.value)} placeholder={t("unitTitle")} aria-label={t("unitTitle")} data-testid="new-unit-title" /></div>
          <Button type="submit" data-testid="add-unit"><Plus className="h-5 w-5" />{t("addUnit")}</Button>
        </form>
      </div>
      <ConfirmDialog open={!!delUnit} onClose={() => setDelUnit(null)} title={t("deleteUnitTitle")} text={t("deleteUnitText")} confirmLabel={t("delete")} danger onConfirm={async () => { if (delUnit) done(await deleteUnitAction(delUnit.id), t("deleted")); setDelUnit(null); }} />
      <ConfirmDialog open={!!delLesson} onClose={() => setDelLesson(null)} title={t("deleteLessonTitle")} text={t("deleteLessonText")} confirmLabel={t("delete")} danger onConfirm={async () => { if (delLesson) done(await deleteLessonAction(delLesson.id), t("deleted")); setDelLesson(null); }} />
    </Section>
  );
}
