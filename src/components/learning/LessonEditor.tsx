"use client";

import { ArrowDown, ArrowLeft, ArrowUp, ClipboardPaste, Eye, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { saveLessonAction, saveMaterialAction, searchMaterialsAction, setLessonStatusAction } from "@/app/actions/content";
import { Field, TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Link, useRouter } from "@/i18n/navigation";
import { isEmptyTextBlock, toEmbedUrl, type Block } from "@/lib/learn-core";
import { parseVocabPaste } from "@/lib/learn-validation";
import { ACCEPT } from "@/lib/upload-client";
import { cn } from "@/lib/utils";
import { LessonBlocksView, type LessonMaterialInfo, type VocabRow } from "./bits";
import { MarkdownEditor } from "./MarkdownEditor";
import { UploadDrop } from "./UploadDrop";
import { VideoEmbed } from "./VideoEmbed";

type Hit = { id: string; title: string; type: string; level: string | null; sizeBytes: number };
const uid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 12) : Math.random().toString(36).slice(2, 14));
const move = <T,>(a: T[], i: number, j: number) => { const c = [...a]; const [x] = c.splice(i, 1); c.splice(j, 0, x!); return c; };

function Picker({ open, onClose, types, onPick }: { open: boolean; onClose: () => void; types: string[]; onPick: (h: Hit) => void }) {
  const t = useTranslations("lrn.crs.ed");
  const tt = useTranslations("lrn.type");
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  useEffect(() => {
    if (!open) return;
    const id = setTimeout(async () => setHits(await searchMaterialsAction(q, types)), 200);
    return () => clearTimeout(id);
  }, [q, open, types]);
  return (
    <Modal open={open} onClose={onClose} title={t("pickTitle")}>
      <label className="flex items-center gap-3 rounded-2xl bg-surface px-4 py-3 shadow-soft"><Search className="h-5 w-5 text-muted" aria-hidden /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search")} aria-label={t("search")} data-testid="picker-search" className="w-full bg-transparent outline-none" /></label>
      <ul className="mt-3 max-h-80 space-y-2 overflow-y-auto" data-testid="picker-list">
        {hits.length === 0 && <li className="px-2 py-3 text-muted">{t("noResults")}</li>}
        {hits.map((h) => <li key={h.id}><button type="button" onClick={() => { onPick(h); onClose(); }} data-testid="picker-hit" className="flex w-full items-center justify-between gap-3 rounded-2xl bg-surface p-3 text-left shadow-soft hover:shadow-lift"><span className="min-w-0"><span className="block truncate font-display font-semibold">{h.title}</span><span className="text-sm text-muted">{tt(h.type as never)}{h.level ? ` · ${h.level}` : ""}</span></span><span className="shrink-0 rounded-xl bg-primary/10 px-3 py-1 font-display text-sm font-semibold text-primary">{t("add")}</span></button></li>)}
      </ul>
    </Modal>
  );
}

export function LessonEditor({ courseId, lesson, initialBlocks, initialVocab, materials: initialMats }: {
  courseId: string; lesson: { id: string; title: string; estimatedMinutes: number; status: string }; initialBlocks: Block[]; initialVocab: VocabRow[]; materials: Record<string, LessonMaterialInfo>;
}) {
  const t = useTranslations("lrn.crs.ed");
  const tl = useTranslations("lrn");
  const err = useErrorText();
  const router = useRouter();
  const [title, setTitle] = useState(lesson.title);
  const [minutes, setMinutes] = useState(lesson.estimatedMinutes);
  const [blocks, setBlocks] = useState<Block[]>(initialBlocks);
  const [vocab, setVocab] = useState<VocabRow[]>(initialVocab);
  const [mats, setMats] = useState(initialMats);
  const [status, setStatus] = useState(lesson.status);
  const [state, setState] = useState<"saved" | "saving" | "unsaved">("saved");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState(false);
  const [picker, setPicker] = useState<{ blockId: string; types: string[] } | null>(null);
  const [paste, setPaste] = useState<{ blockId: string; text: string } | null>(null);
  const first = useRef(true);
  const seq = useRef(0);

  const touch = () => setState("unsaved");
  const upd = (id: string, patch: Partial<Block>) => { setBlocks((bs) => bs.map((b) => (b.id === id ? ({ ...b, ...patch } as Block) : b))); touch(); };

  async function save(silent = false) {
    const mine = ++seq.current;
    setState("saving");
    const r = await saveLessonAction({ id: lesson.id, title, estimatedMinutes: minutes, blocks, vocabulary: vocab });
    if (mine !== seq.current) return;
    if (!r.ok) { setErrors(r.errors); setState("unsaved"); if (!silent) toast.error(err(Object.values(r.errors)[0]) ?? "!"); return; }
    setErrors({}); setState("saved"); if (!silent) toast.success(t("saved"));
  }
  // drafts save by themselves; a published lesson is live, so it only changes when the editor presses Save
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (status !== "DRAFT" || state === "saved") return;
    const id = setTimeout(() => void save(true), 2000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, minutes, blocks, vocab]);
  useEffect(() => {
    const on = (e: BeforeUnloadEvent) => { if (state !== "saved") { e.preventDefault(); e.returnValue = t("leave"); } };
    window.addEventListener("beforeunload", on);
    return () => window.removeEventListener("beforeunload", on);
  }, [state, t]);

  const add = (type: Block["type"]) => {
    const id = uid();
    const b: Block = type === "text" || type === "callout" ? { id, type, markdown: "" } : type === "video" ? { id, type, url: "" } : type === "audio" ? { id, type, materialId: "" } : type === "attachments" ? { id, type, materialIds: [] } : { id, type: "vocabulary" };
    setBlocks((bs) => [...bs, b]); touch();
  };
  const hasVocab = blocks.some((b) => b.type === "vocabulary");
  const label = (b: Block) => t(b.type);
  const small = "grid h-9 w-9 place-items-center rounded-xl text-muted transition-colors hover:bg-primary/10 hover:text-primary disabled:opacity-30";

  async function uploadAudio(blockId: string, r: { key: string; name: string; size: number }) {
    const res = await saveMaterialAction({ title: r.name.replace(/\.[^.]+$/, ""), description: "", type: "AUDIO", category: "AUDIO", skill: "LISTENING", level: null, language: "EN", fileKey: r.key, originalName: r.name, sizeBytes: r.size, url: null, coverKey: null, removeCover: false, allowDownload: true, status: "PUBLISHED", visibility: "GROUPS", groupIds: [] });
    if (!res.ok) return void toast.error(err(Object.values(res.errors)[0]) ?? "!");
    setMats((m) => ({ ...m, [res.id]: { id: res.id, title: r.name.replace(/\.[^.]+$/, ""), type: "AUDIO", sizeBytes: r.size, allowDownload: true } }));
    upd(blockId, { materialId: res.id } as Partial<Block>);
  }

  return (
    <div className="space-y-5" data-testid="lesson-editor">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={`/admin/courses/${courseId}`} className="inline-flex items-center gap-2 font-display font-semibold text-primary" onClick={(e) => { if (state !== "saved" && !window.confirm(t("leave"))) e.preventDefault(); }}><ArrowLeft className="h-4 w-4" />{t("back")}</Link>
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("text-sm font-semibold", state === "unsaved" ? "text-[#b24a22] dark:text-coral" : "text-muted")} role="status" data-testid="save-state">{state === "saving" ? t("saving") : state === "saved" ? t("saved") : t("unsaved")}</span>
          <Button type="button" variant="ghost" onClick={() => setPreview((p) => !p)} data-testid="preview-toggle">{preview ? <Pencil className="h-4 w-4" /> : <Eye className="h-4 w-4" />}{preview ? t("edit") : t("preview")}</Button>
          <Button type="button" onClick={() => void save()} disabled={state === "saving"} data-testid="save-lesson">{state === "saving" && <Loader2 className="h-5 w-5 animate-spin" />}{t("save")}</Button>
          {status !== "PUBLISHED"
            ? <Button type="button" variant="sun" data-testid="publish-lesson" onClick={async () => { await save(true); const r = await setLessonStatusAction(lesson.id, "PUBLISHED"); if (r.ok) { setStatus("PUBLISHED"); toast.success(t("saved")); router.refresh(); } }}>{t("publish")}</Button>
            : <Button type="button" variant="ghost" data-testid="unpublish-lesson" onClick={async () => { const r = await setLessonStatusAction(lesson.id, "DRAFT"); if (r.ok) { setStatus("DRAFT"); router.refresh(); } }}>{t("unpublish")}</Button>}
        </div>
      </div>
      <p className="text-sm text-muted">{t("autosave")}</p>

      {preview ? (
        <article className="card mx-auto max-w-3xl p-5 sm:p-8" data-testid="lesson-preview"><h1 className="mb-1 text-3xl font-bold">{title}</h1><p className="mb-5 text-muted">{tl("min", { n: minutes })}</p><LessonBlocksView blocks={blocks} vocabulary={vocab} materials={mats} links={false} /></article>
      ) : (
        <>
          <div className="card grid gap-4 p-5 sm:grid-cols-[1fr_180px]">
            <Field label={t("title")} error={err(errors.title)} htmlFor="l-title"><TextInput id="l-title" value={title} onChange={(e) => { setTitle(e.target.value); touch(); }} maxLength={160} invalid={!!errors.title} data-testid="l-title" /></Field>
            <Field label={t("minutes")} error={err(errors.estimatedMinutes)} htmlFor="l-min"><TextInput id="l-min" type="number" min={1} max={600} value={minutes} onChange={(e) => { setMinutes(Number(e.target.value)); touch(); }} invalid={!!errors.estimatedMinutes} data-testid="l-minutes" /></Field>
          </div>
          {errors.blocks && <p role="alert" className="rounded-2xl bg-pink/10 px-4 py-3 font-semibold text-pink">{err(errors.blocks)}</p>}
          {blocks.some(isEmptyTextBlock) && <p role="status" data-testid="empty-block-warning" className="rounded-2xl bg-sun/20 px-4 py-3 text-sm font-semibold text-[#8a6100] ring-1 ring-sun/50 dark:text-sun">{t("emptyWarning")}</p>}
          {blocks.length === 0 && <p className="rounded-2xl bg-surface-2 px-4 py-6 text-center text-muted ring-1 ring-line">{t("empty")}</p>}
          <ol className="space-y-4">
            {blocks.map((b, i) => (
              <li key={b.id} className="card p-4 sm:p-5" data-testid="block" data-type={b.type}>
                <div className="mb-3 flex items-center justify-between gap-2"><h3 className="font-display text-lg font-semibold">{label(b)}</h3>
                  <div className="flex items-center gap-0.5">
                    <button type="button" className={small} disabled={i === 0} onClick={() => { setBlocks(move(blocks, i, i - 1)); touch(); }} aria-label={t("moveUp")} title={t("moveUp")}><ArrowUp className="h-4 w-4" /></button>
                    <button type="button" className={small} disabled={i === blocks.length - 1} onClick={() => { setBlocks(move(blocks, i, i + 1)); touch(); }} aria-label={t("moveDown")} title={t("moveDown")}><ArrowDown className="h-4 w-4" /></button>
                    <button type="button" className={cn(small, "hover:!bg-pink/10 hover:!text-pink")} onClick={() => { setBlocks(blocks.filter((x) => x.id !== b.id)); touch(); }} aria-label={t("remove")} title={t("remove")} data-testid="remove-block"><Trash2 className="h-4 w-4" /></button>
                  </div></div>
                {(b.type === "text" || b.type === "callout") && <MarkdownEditor value={b.markdown} onChange={(v) => upd(b.id, { markdown: v } as Partial<Block>)} label={label(b)} rows={b.type === "text" ? 9 : 4} />}
                {b.type === "video" && (
                  <div className="space-y-3"><TextInput value={b.url} onChange={(e) => upd(b.id, { url: e.target.value } as Partial<Block>)} placeholder="https://www.youtube.com/watch?v=…" aria-label={t("videoUrl")} data-testid="video-url" />
                    {b.url && !toEmbedUrl(b.url) && <p role="alert" className="text-sm font-semibold text-pink" data-testid="video-bad">{t("videoBad")}</p>}{b.url && toEmbedUrl(b.url) && <VideoEmbed url={b.url} title={label(b)} />}</div>)}
                {b.type === "audio" && (
                  <div className="space-y-3">
                    {b.materialId && mats[b.materialId] ? <p className="rounded-2xl bg-mint/15 px-4 py-2.5 font-semibold" data-testid="audio-chosen">{mats[b.materialId]!.title}</p> : <p className="text-muted">{t("audioNone")}</p>}
                    <div className="grid gap-3 sm:grid-cols-2"><Button type="button" variant="ghost" onClick={() => setPicker({ blockId: b.id, types: ["AUDIO"] })} data-testid="audio-pick">{t("audioPick")}</Button>
                      <UploadDrop purpose="file" accept={ACCEPT.audio} compact label={t("audioUpload")} testId={`audio-drop-${b.id}`} onDone={(r) => void uploadAudio(b.id, { key: r.key, name: r.name, size: r.size })} /></div>
                  </div>)}
                {b.type === "attachments" && (
                  <div className="space-y-3">
                    {b.materialIds.length === 0 ? <p className="text-muted">{t("attachNone")}</p> : <ul className="space-y-2">{b.materialIds.map((mid) => (<li key={mid} className="flex items-center justify-between gap-2 rounded-2xl bg-surface-2 px-4 py-2.5 ring-1 ring-line" data-testid="attached"><span className="min-w-0 truncate font-semibold">{mats[mid]?.title ?? mid}</span><button type="button" className={small} onClick={() => upd(b.id, { materialIds: b.materialIds.filter((x) => x !== mid) } as Partial<Block>)} aria-label={t("remove")}><Trash2 className="h-4 w-4" /></button></li>))}</ul>}
                    <Button type="button" variant="ghost" onClick={() => setPicker({ blockId: b.id, types: [] })} data-testid="attach-pick"><Plus className="h-4 w-4" />{t("attachPick")}</Button>
                  </div>)}
                {b.type === "vocabulary" && (
                  <div className="space-y-3" data-testid="vocab-editor">
                    <div className="hidden grid-cols-[1fr_1fr_1fr_1.2fr_auto] gap-2 px-1 text-sm font-semibold text-muted md:grid"><span>{t("word")}</span><span>{t("uz")}</span><span>{t("ru")}</span><span>{t("example")}</span><span className="w-9" /></div>
                    {vocab.map((r, ri) => (
                      <div key={ri} className="grid gap-2 rounded-2xl bg-surface-2 p-2 ring-1 ring-line md:grid-cols-[1fr_1fr_1fr_1.2fr_auto] md:bg-transparent md:p-0 md:ring-0" data-testid="vocab-edit-row">
                        {(["word", "translationUz", "translationRu", "example"] as const).map((k) => <TextInput key={k} value={r[k]} aria-label={t(k === "word" ? "word" : k === "translationUz" ? "uz" : k === "translationRu" ? "ru" : "example")} placeholder={t(k === "word" ? "word" : k === "translationUz" ? "uz" : k === "translationRu" ? "ru" : "example")} className="!py-2.5" onChange={(e) => { setVocab((v) => v.map((x, xi) => (xi === ri ? { ...x, [k]: e.target.value } : x))); touch(); }} data-testid={`vocab-${k}`} />)}
                        <button type="button" className={cn(small, "hover:!bg-pink/10 hover:!text-pink")} onClick={() => { setVocab((v) => v.filter((_, xi) => xi !== ri)); touch(); }} aria-label={t("remove")}><Trash2 className="h-4 w-4" /></button>
                      </div>))}
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" variant="ghost" onClick={() => { setVocab((v) => [...v, { word: "", translationUz: "", translationRu: "", example: "" }]); touch(); }} data-testid="vocab-add"><Plus className="h-4 w-4" />{t("vocabAdd")}</Button>
                      <Button type="button" variant="ghost" onClick={() => setPaste({ blockId: b.id, text: "" })} data-testid="vocab-paste"><ClipboardPaste className="h-4 w-4" />{t("vocabPaste")}</Button>
                    </div>
                  </div>)}
              </li>
            ))}
          </ol>
          <div className="card p-4" data-testid="add-block-bar"><p className="mb-2 font-display text-sm font-semibold text-muted">{t("addBlock")}</p>
            <div className="flex flex-wrap gap-2">{(["text", "callout", "video", "audio", "attachments", "vocabulary"] as const).map((x) => (
              <button key={x} type="button" disabled={x === "vocabulary" && hasVocab} title={x === "vocabulary" && hasVocab ? t("onlyOneVocab") : undefined} onClick={() => add(x)} data-testid={`add-${x}`} className="inline-flex items-center gap-1.5 rounded-2xl bg-surface-2 px-4 py-2.5 font-display font-semibold ring-1 ring-line transition-colors hover:bg-primary/10 hover:text-primary disabled:opacity-40"><Plus className="h-4 w-4" />{t(x)}</button>))}</div></div>
        </>
      )}

      <Picker open={!!picker} onClose={() => setPicker(null)} types={picker?.types ?? []} onPick={(h) => {
        if (!picker) return;
        setMats((m) => ({ ...m, [h.id]: { id: h.id, title: h.title, type: h.type, sizeBytes: h.sizeBytes, allowDownload: true } }));
        setBlocks((bs) => bs.map((b) => (b.id !== picker.blockId ? b : b.type === "audio" ? { ...b, materialId: h.id } : b.type === "attachments" ? { ...b, materialIds: [...new Set([...b.materialIds, h.id])] } : b))); touch();
      }} />
      <Modal open={!!paste} onClose={() => setPaste(null)} title={t("vocabPaste")}>
        <p className="mb-2 text-sm text-muted">{t("vocabPasteHint")}</p>
        <textarea value={paste?.text ?? ""} onChange={(e) => setPaste((p) => (p ? { ...p, text: e.target.value } : p))} rows={8} data-testid="vocab-paste-text" className="w-full rounded-2xl bg-surface px-4 py-3 font-mono text-sm ring-1 ring-line outline-none focus:ring-4 focus:ring-primary/30" />
        <div className="mt-4 flex justify-end"><Button type="button" data-testid="vocab-paste-apply" onClick={() => { const rows = parseVocabPaste(paste?.text ?? ""); setVocab((v) => [...v.filter((r) => r.word), ...rows].slice(0, 300)); setPaste(null); touch(); }}>{t("vocabApply")}</Button></div>
      </Modal>
    </div>
  );
}
