/* eslint-disable @next/next/no-img-element -- images come from our own authenticated /api/media route, next/image cannot optimise them */
"use client";

import { Loader2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveMaterialAction } from "@/app/actions/content";
import { ConfirmDialog, PageHeader, Section } from "@/components/admin/common";
import { Field, SelectInput, TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Link, useRouter } from "@/i18n/navigation";
import { CONTENT_LANGUAGES, CONTENT_LEVELS, MATERIAL_CATEGORIES, MATERIAL_SKILLS } from "@/lib/learn-core";
import { ACCEPT, mediaUrl, type UploadResult } from "@/lib/upload-client";
import { cn } from "@/lib/utils";
import { UploadDrop } from "./UploadDrop";

export interface MaterialFormValue {
  id?: string; title: string; description: string; type: string; category: string; skill: string; level: string | null; language: string;
  originalName: string | null; sizeBytes: number; url: string | null; coverPath: string | null; allowDownload: boolean; status: string; visibility: string; groupIds: string[]; hasFile: boolean;
}
export const EMPTY_MATERIAL: MaterialFormValue = { title: "", description: "", type: "PDF", category: "TEXTBOOK", skill: "GENERAL", level: null, language: "EN", originalName: null, sizeBytes: 0, url: null, coverPath: null, allowDownload: true, status: "PUBLISHED", visibility: "GROUPS", groupIds: [], hasFile: false };

type Source = "file" | "VIDEO_LINK" | "LINK";
const sel = "w-full";

/** Create / edit a material: a file (uploaded with progress) or a YouTube / Vimeo / web link, cover, download switch, status, visibility and groups. */
export function MaterialForm({ initial, groups, isAdmin, onDelete }: { initial: MaterialFormValue; groups: { id: string; name: string; level: string | null }[]; isAdmin: boolean; onDelete?: () => Promise<void> }) {
  const t = useTranslations("lrn");
  const tf = useTranslations("lrn.mat.form");
  const err = useErrorText();
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [source, setSource] = useState<Source>(initial.type === "VIDEO_LINK" ? "VIDEO_LINK" : initial.type === "LINK" ? "LINK" : "file");
  const [file, setFile] = useState<{ key: string; name: string; size: number } | null>(null);
  const [cover, setCover] = useState<string | null>(null);
  const [removeCover, setRemoveCover] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmDel, setConfirmDel] = useState(false);
  const [pending, start] = useTransition();
  const set = <K extends keyof MaterialFormValue>(k: K, val: MaterialFormValue[K]) => setV((s) => ({ ...s, [k]: val }));

  function uploaded(r: UploadResult) {
    setFile({ key: r.key, name: r.name, size: r.size });
    setV((s) => ({ ...s, type: r.kind, originalName: r.name, title: s.title || r.name.replace(/\.[^.]+$/, ""), category: s.category === "TEXTBOOK" && r.kind === "AUDIO" ? "AUDIO" : s.category, skill: s.skill === "GENERAL" && r.kind === "AUDIO" ? "LISTENING" : s.skill }));
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const type = source === "file" ? v.type : source;
      const res = await saveMaterialAction({
        id: v.id, title: v.title, description: v.description, type, category: v.category, skill: v.skill, level: v.level, language: v.language,
        fileKey: source === "file" ? file?.key ?? null : null, originalName: source === "file" ? file?.name ?? v.originalName : null, sizeBytes: file?.size ?? v.sizeBytes,
        url: source === "file" ? null : v.url, coverKey: cover, removeCover, allowDownload: v.allowDownload, status: v.status, visibility: v.visibility, groupIds: v.groupIds,
      });
      if (!res.ok) { setErrors(res.errors); if (res.errors.form) toast.error(err(res.errors.form)); return; }
      toast.success(tf("saved")); router.push("/admin/materials"); router.refresh();
    });
  }
  const coverUrl = removeCover ? null : mediaUrl(cover ?? v.coverPath);
  const toggleGroup = (id: string) => set("groupIds", v.groupIds.includes(id) ? v.groupIds.filter((g) => g !== id) : [...v.groupIds, id]);
  const field = (k: string) => err(errors[k]);
  return (
    <form method="post" onSubmit={submit} noValidate className="space-y-5" data-testid="material-form">
      <PageHeader title={v.id ? t("mat.edit") : t("mat.add")} back={<Link href="/admin/materials" className="mb-2 inline-block font-display font-semibold text-primary">← {t("mat.title")}</Link>} />
      <div className="grid items-start gap-5 xl:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          <Section>
            <div className="space-y-4">
              <Field label={tf("title")} error={field("title")} htmlFor="m-title"><TextInput id="m-title" value={v.title} onChange={(e) => set("title", e.target.value)} invalid={!!errors.title} maxLength={160} data-testid="m-title" /></Field>
              <Field label={tf("description")} error={field("description")} htmlFor="m-desc"><textarea id="m-desc" rows={3} value={v.description} onChange={(e) => set("description", e.target.value)} maxLength={2000} className="w-full resize-y rounded-2xl bg-surface-2 px-4 py-3.5 ring-1 ring-line outline-none focus:ring-4 focus:ring-primary/30" /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={tf("category")} htmlFor="m-cat"><SelectInput id="m-cat" className={sel} value={v.category} onChange={(e) => set("category", e.target.value)}>{MATERIAL_CATEGORIES.map((c) => <option key={c} value={c}>{t(`cat.${c}` as never)}</option>)}</SelectInput></Field>
                <Field label={tf("skill")} htmlFor="m-skill"><SelectInput id="m-skill" className={sel} value={v.skill} onChange={(e) => set("skill", e.target.value)}>{MATERIAL_SKILLS.map((c) => <option key={c} value={c}>{t(`skill.${c}` as never)}</option>)}</SelectInput></Field>
                <Field label={tf("level")} error={field("level")} htmlFor="m-level"><SelectInput id="m-level" className={sel} value={v.level ?? ""} onChange={(e) => set("level", e.target.value || null)}><option value="">—</option>{CONTENT_LEVELS.map((c) => <option key={c} value={c}>{c}</option>)}</SelectInput></Field>
                <Field label={tf("language")} htmlFor="m-lang"><SelectInput id="m-lang" className={sel} value={v.language} onChange={(e) => set("language", e.target.value)}>{CONTENT_LANGUAGES.map((c) => <option key={c} value={c}>{t(`lang.${c}` as never)}</option>)}</SelectInput></Field>
              </div>
            </div>
          </Section>
          <Section title={tf("file")}>
            <div className="mb-4 flex flex-wrap gap-2" role="radiogroup" aria-label={tf("type")}>
              {(["file", "VIDEO_LINK", "LINK"] as const).map((s) => (
                <button key={s} type="button" role="radio" aria-checked={source === s} onClick={() => setSource(s)} data-testid={`source-${s}`} className={cn("rounded-2xl px-4 py-2.5 font-display font-semibold transition-colors", source === s ? "bg-primary text-white shadow-clay" : "bg-surface-2 text-muted ring-1 ring-line hover:text-ink")}>{s === "file" ? tf("file") : t(`type.${s}` as never)}</button>))}
            </div>
            {source === "file" ? (
              <div className="space-y-2">
                {(file || (v.hasFile && v.originalName)) && <p className="rounded-2xl bg-mint/15 px-4 py-2.5 font-semibold" data-testid="file-info">{file ? tf("uploaded", { name: file.name }) : tf("current", { name: v.originalName ?? "" })}</p>}
                <UploadDrop purpose="file" accept={ACCEPT.file} onDone={uploaded} label={v.hasFile || file ? tf("replace") : undefined} testId="file-drop" />
                {errors.file && <p role="alert" className="text-sm font-semibold text-pink">{field("file")}</p>}
              </div>
            ) : (
              <Field label={source === "VIDEO_LINK" ? tf("urlVideo") : tf("urlLink")} error={field("url")} htmlFor="m-url"><TextInput id="m-url" type="url" inputMode="url" value={v.url ?? ""} onChange={(e) => set("url", e.target.value)} placeholder="https://" invalid={!!errors.url} data-testid="m-url" /></Field>
            )}
          </Section>
        </div>
        <div className="space-y-5">
          <Section title={tf("cover")}>
            <div className="space-y-3">
              {coverUrl && <div className="relative aspect-video overflow-hidden rounded-2xl bg-surface-2">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={coverUrl} alt="" className="h-full w-full object-cover" /><button type="button" onClick={() => { setCover(null); setRemoveCover(true); }} aria-label={tf("removeCover")} className="absolute right-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-deep/70 text-white"><X className="h-4 w-4" /></button></div>}
              <UploadDrop purpose="cover" accept={ACCEPT.image} compact label={tf("coverDrop")} onDone={(r) => { setCover(r.key); setRemoveCover(false); }} testId="cover-drop" />
              {errors.cover && <p role="alert" className="text-sm font-semibold text-pink">{field("cover")}</p>}
            </div>
          </Section>
          <Section>
            <div className="space-y-4">
              <label className="flex cursor-pointer items-start gap-3"><input type="checkbox" checked={v.allowDownload} onChange={(e) => set("allowDownload", e.target.checked)} data-testid="m-allow-download" className="mt-1 h-5 w-5 accent-[rgb(var(--primary))]" /><span><span className="block font-display font-semibold">{tf("allowDownload")}</span><span className="block text-sm text-muted">{tf("allowDownloadHint")}</span></span></label>
              <Field label={tf("status")} htmlFor="m-status"><SelectInput id="m-status" className={sel} value={v.status} onChange={(e) => set("status", e.target.value)} data-testid="m-status">{(["PUBLISHED", "DRAFT", "ARCHIVED"] as const).map((s) => <option key={s} value={s}>{t(`st.${s}`)}</option>)}</SelectInput></Field>
              <fieldset><legend className="mb-1.5 font-display text-sm font-semibold">{tf("visibility")}</legend>
                <div className="space-y-2" role="radiogroup">
                  {(["GROUPS", "ALL"] as const).map((x) => { const off = x === "ALL" && !isAdmin; return (
                    <label key={x} className={cn("flex items-center gap-3 rounded-2xl px-4 py-3 ring-1", v.visibility === x ? "bg-primary/10 ring-2 ring-primary" : "bg-surface-2 ring-line", off ? "cursor-not-allowed opacity-60" : "cursor-pointer")}>
                      <input type="radio" name="vis" checked={v.visibility === x} disabled={off} onChange={() => set("visibility", x)} data-testid={`vis-${x}`} className="h-4 w-4 accent-[rgb(var(--primary))]" /><span className="font-display font-semibold">{t(`vis.${x}`)}</span>{off && <span className="text-xs text-muted">{tf("allOnlyAdmin")}</span>}
                    </label>); })}
                </div>
                {errors.visibility && <p role="alert" className="mt-1 text-sm font-semibold text-pink">{field("visibility")}</p>}
              </fieldset>
              {v.visibility === "GROUPS" && (
                <fieldset data-testid="m-groups"><legend className="mb-1 font-display text-sm font-semibold">{tf("groups")}</legend><p className="mb-2 text-sm text-muted">{tf("groupsHint")}</p>
                  {groups.length === 0 ? <p className="text-muted">{tf("noGroups")}</p> : <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-1">{groups.map((g) => (
                    <li key={g.id}><label className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 hover:bg-primary/5"><input type="checkbox" checked={v.groupIds.includes(g.id)} onChange={() => toggleGroup(g.id)} data-testid="m-group" className="h-4 w-4 accent-[rgb(var(--primary))]" /><span className="font-semibold">{g.name}</span>{g.level && <span className="text-sm text-muted">{g.level}</span>}</label></li>))}</ul>}
                </fieldset>)}
            </div>
          </Section>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>{onDelete && <button type="button" onClick={() => setConfirmDel(true)} data-testid="delete-this" className="rounded-2xl px-4 py-2.5 font-display font-semibold text-pink hover:bg-pink/10">{tf("delete")}</button>}</div>
        <Button type="submit" disabled={pending} data-testid="m-save">{pending && <Loader2 className="h-5 w-5 animate-spin" />}{tf("save")}</Button>
      </div>
      {onDelete && <ConfirmDialog open={confirmDel} onClose={() => setConfirmDel(false)} title={tf("deleteTitle")} text={tf("deleteText")} confirmLabel={tf("delete")} danger onConfirm={onDelete} />}
    </form>
  );
}
