/* eslint-disable @next/next/no-img-element -- images come from our own authenticated /api/media route, next/image cannot optimise them */
"use client";

import { Loader2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { deleteCourseAction, saveCourseAction, setCourseStatusAction } from "@/app/actions/content";
import { ConfirmDialog, Section } from "@/components/admin/common";
import { Field, SelectInput, TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import { CONTENT_LANGUAGES, CONTENT_LEVELS } from "@/lib/learn-core";
import { ACCEPT, mediaUrl } from "@/lib/upload-client";
import { cn } from "@/lib/utils";
import { UploadDrop } from "./UploadDrop";

export interface CourseFormValue { id?: string; title: string; description: string; level: string | null; language: string; coverPath: string | null; visibility: string; groupIds: string[]; status?: string }
export const EMPTY_COURSE: CourseFormValue = { title: "", description: "", level: null, language: "EN", coverPath: null, visibility: "GROUPS", groupIds: [] };

/** Course details + assignment (which groups, or all students for admins) + status actions (publish, archive, delete with confirmation). */
export function CourseForm({ initial, groups, isAdmin }: { initial: CourseFormValue; groups: { id: string; name: string; level: string | null }[]; isAdmin: boolean }) {
  const t = useTranslations("lrn");
  const td = useTranslations("lrn.crs.detail");
  const tf = useTranslations("lrn.mat.form");
  const err = useErrorText();
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [cover, setCover] = useState<string | null>(null);
  const [removeCover, setRemoveCover] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmDel, setConfirmDel] = useState(false);
  const [pending, start] = useTransition();
  const set = <K extends keyof CourseFormValue>(k: K, val: CourseFormValue[K]) => setV((s) => ({ ...s, [k]: val }));
  const toggle = (id: string) => set("groupIds", v.groupIds.includes(id) ? v.groupIds.filter((g) => g !== id) : [...v.groupIds, id]);
  const coverUrl = removeCover ? null : mediaUrl(cover ?? v.coverPath);

  function save(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await saveCourseAction({ id: v.id, title: v.title, description: v.description, level: v.level, language: v.language, coverKey: cover, removeCover, visibility: v.visibility, groupIds: v.groupIds });
      if (!r.ok) { setErrors(r.errors); if (r.errors.form) toast.error(err(r.errors.form)); return; }
      setErrors({}); toast.success(td("saved"));
      if (!v.id) router.push(`/admin/courses/${r.id}`); else router.refresh();
    });
  }
  async function status(s: "DRAFT" | "PUBLISHED" | "ARCHIVED") {
    const r = await setCourseStatusAction(v.id!, s);
    if (!r.ok) return void toast.error(err(Object.values(r.errors)[0]) ?? td("needLesson"));
    toast.success(td("statusDone")); set("status", s); router.refresh();
  }
  return (
    <form method="post" onSubmit={save} noValidate className="space-y-5" data-testid="course-form">
      <div className="grid items-start gap-5 xl:grid-cols-[1.4fr_1fr]">
        <Section title={td("title")}>
          <div className="space-y-4">
            <Field label={td("name")} error={err(errors.title)} htmlFor="c-title"><TextInput id="c-title" value={v.title} onChange={(e) => set("title", e.target.value)} invalid={!!errors.title} maxLength={160} data-testid="c-title" /></Field>
            <Field label={td("description")} htmlFor="c-desc"><textarea id="c-desc" rows={3} value={v.description} onChange={(e) => set("description", e.target.value)} maxLength={2000} className="w-full resize-y rounded-2xl bg-surface-2 px-4 py-3.5 ring-1 ring-line outline-none focus:ring-4 focus:ring-primary/30" /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={td("level")} htmlFor="c-level"><SelectInput id="c-level" className="w-full" value={v.level ?? ""} onChange={(e) => set("level", e.target.value || null)}><option value="">—</option>{CONTENT_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</SelectInput></Field>
              <Field label={td("language")} htmlFor="c-lang"><SelectInput id="c-lang" className="w-full" value={v.language} onChange={(e) => set("language", e.target.value)}>{CONTENT_LANGUAGES.map((l) => <option key={l} value={l}>{t(`lang.${l}`)}</option>)}</SelectInput></Field>
            </div>
            <div>
              <p className="mb-1.5 font-display text-sm font-semibold">{td("cover")}</p>
              {coverUrl && <div className="relative mb-3 aspect-video max-w-xs overflow-hidden rounded-2xl bg-surface-2">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={coverUrl} alt="" className="h-full w-full object-cover" /><button type="button" onClick={() => { setCover(null); setRemoveCover(true); }} aria-label={tf("removeCover")} className="absolute right-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-deep/70 text-white"><X className="h-4 w-4" /></button></div>}
              <UploadDrop purpose="cover" accept={ACCEPT.image} compact label={tf("coverDrop")} onDone={(r) => { setCover(r.key); setRemoveCover(false); }} testId="course-cover-drop" />
            </div>
          </div>
        </Section>
        <Section title={td("visibility")}>
          <div className="space-y-4">
            <div className="space-y-2" role="radiogroup">
              {(["GROUPS", "ALL"] as const).map((x) => { const off = x === "ALL" && !isAdmin; return (
                <label key={x} className={cn("flex items-center gap-3 rounded-2xl px-4 py-3 ring-1", v.visibility === x ? "bg-primary/10 ring-2 ring-primary" : "bg-surface-2 ring-line", off ? "cursor-not-allowed opacity-60" : "cursor-pointer")}>
                  <input type="radio" name="cvis" checked={v.visibility === x} disabled={off} onChange={() => set("visibility", x)} data-testid={`cvis-${x}`} className="h-4 w-4 accent-[rgb(var(--primary))]" /><span className="font-display font-semibold">{t(`vis.${x}`)}</span>{off && <span className="text-xs text-muted">{tf("allOnlyAdmin")}</span>}
                </label>); })}
            </div>
            {errors.visibility && <p role="alert" className="text-sm font-semibold text-pink">{err(errors.visibility)}</p>}
            {v.visibility === "GROUPS" && (
              <fieldset data-testid="c-groups"><legend className="mb-1 font-display text-sm font-semibold">{td("groups")}</legend><p className="mb-2 text-sm text-muted">{td("assignHint")}</p>
                {groups.length === 0 ? <p className="text-muted">{tf("noGroups")}</p> : <ul className="max-h-60 space-y-1.5 overflow-y-auto pr-1">{groups.map((g) => (
                  <li key={g.id}><label className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 hover:bg-primary/5"><input type="checkbox" checked={v.groupIds.includes(g.id)} onChange={() => toggle(g.id)} data-testid="c-group" className="h-4 w-4 accent-[rgb(var(--primary))]" /><span className="font-semibold">{g.name}</span>{g.level && <span className="text-sm text-muted">{g.level}</span>}</label></li>))}</ul>}
              </fieldset>)}
          </div>
        </Section>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2" data-testid="course-status-actions">
          {v.id && <span data-grow className="rounded-full bg-line px-3 py-1 text-sm font-bold" data-testid="course-status">{t(`st.${v.status ?? "DRAFT"}` as never)}</span>}
          {v.id && v.status !== "PUBLISHED" && <Button type="button" variant="sun" onClick={() => void status("PUBLISHED")} data-testid="publish-course">{td("publish")}</Button>}
          {v.id && v.status === "PUBLISHED" && <Button type="button" variant="ghost" onClick={() => void status("DRAFT")} data-testid="unpublish-course">{td("unpublish")}</Button>}
          {v.id && v.status !== "ARCHIVED" && <Button type="button" variant="ghost" onClick={() => void status("ARCHIVED")}>{td("archive")}</Button>}
          {v.id && v.status === "ARCHIVED" && <Button type="button" variant="ghost" onClick={() => void status("DRAFT")}>{td("restore")}</Button>}
          {v.id && <button type="button" onClick={() => setConfirmDel(true)} className="rounded-2xl px-4 py-2.5 font-display font-semibold text-pink hover:bg-pink/10">{td("delete")}</button>}
        </div>
        <Button type="submit" disabled={pending} data-testid="c-save">{pending && <Loader2 className="h-5 w-5 animate-spin" />}{td("save")}</Button>
      </div>
      {v.id && <ConfirmDialog open={confirmDel} onClose={() => setConfirmDel(false)} title={td("deleteTitle")} text={td("deleteText")} confirmLabel={td("delete")} danger onConfirm={async () => { const r = await deleteCourseAction(v.id!); if (r.ok) { toast.success(td("deleted")); router.push("/admin/courses"); router.refresh(); } }} />}
    </form>
  );
}
