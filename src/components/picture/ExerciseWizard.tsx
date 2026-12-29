"use client";
/* eslint-disable @next/next/no-img-element -- our own private, already-resized WebP served by an authorized route */

import { Check, Loader2, Pencil, Play, RefreshCw, Send, Sparkles, Square, Undo2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { confirmSentencesAction, deleteExerciseAction, editOptionAction, imageStepAction, makeVariantsAction, publishAction, regenerateOptionAction, regenerateSceneAction, toggleItemAction, unpublishAction } from "@/app/actions/picture-story";
import { Highlighted } from "@/components/picture/Highlighted";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import { MAX_ITEMS } from "@/lib/picture-core";
import { cn } from "@/lib/utils";

export interface WOption { id: string; order: number; kind: string; isCorrect: boolean; text: string; imagePrompt: string; note: string; imageStatus: string; imageError: string; imageVersion: number }
export interface WItem { id: string; order: number; sentence: string; marks: { word: string; start: number; end: number }[]; selected: boolean; question: string; scenePrompt: string; sceneStatus: string; sceneError: string; sceneVersion: number; options: WOption[] }
export interface WExercise { id: string; title: string; status: string; character: string; error: string; report: { words: number; sentences: number; picked: number; missing: string[]; foundWords: number; source?: "OCR" | "DOCX"; markedNotInList?: string[]; listNotMarked?: string[]; boldMissing?: boolean; variants?: { model: string; fallback: boolean } }; groupIds: string[]; items: WItem[]; book: { title: string }; unit: number }
export interface Keys { gemini: boolean; images: boolean }

const STEPS = ["SELECTING", "CONFIRMED", "DRAFT", "PUBLISHED"] as const;
const errKey = (r: unknown) => { const c = (r as { code?: string })?.code; return `err.${c ?? "failed"}`; };

function Stepper({ status }: { status: string }) {
  const t = useTranslations("ps.wiz");
  const at = STEPS.indexOf(status as (typeof STEPS)[number]);
  return (
    <ol className="flex flex-wrap gap-2" aria-label={t("steps")}>
      {STEPS.map((s, i) => (
        <li key={s} aria-current={i === at ? "step" : undefined} className={cn("flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-bold", i < at ? "bg-mint/20 text-[#058a68] dark:text-mint" : i === at ? "bg-primary text-white shadow-clay" : "bg-surface-2 text-muted")}>
          {i < at ? <Check className="h-4 w-4" /> : <span>{i + 1}</span>}{t(`step.${s}` as never)}
        </li>
      ))}
    </ol>
  );
}

function Report({ r }: { r: WExercise["report"] }) {
  const t = useTranslations("ps.wiz");
  return (
    <div className="card space-y-2 p-5" data-testid="ps-report">
      <h3 className="text-lg font-semibold">{t("report.title")}</h3>
      <dl className="grid gap-3 sm:grid-cols-3">
        <div><dt className="text-sm text-muted">{t("report.words")}</dt><dd className="font-display text-2xl font-bold" data-testid="ps-report-words">{r.words}</dd></div>
        <div><dt className="text-sm text-muted">{t("report.picked")}</dt><dd className="font-display text-2xl font-bold" data-testid="ps-report-picked">{r.picked} <span className="text-base font-normal text-muted">/ {r.sentences}</span></dd></div>
        <div><dt className="text-sm text-muted">{t("report.found")}</dt><dd className="font-display text-2xl font-bold">{r.foundWords} <span className="text-base font-normal text-muted">/ {r.words}</span></dd></div>
      </dl>
      <p className={cn("text-sm", r.missing.length ? "font-semibold text-[#8a6100] dark:text-sun" : "text-muted")} data-testid="ps-report-missing">
        {r.missing.length ? t("report.missing", { n: r.missing.length, list: r.missing.join(", ") }) : t("report.noneMissing")}
      </p>
      {r.variants && <p className={cn("text-sm", r.variants.fallback ? "font-semibold text-[#8a6100] dark:text-sun" : "text-muted")} data-testid="ps-report-model">{t(r.variants.fallback ? "report.modelFallback" : "report.model", { model: r.variants.model })}</p>}
      {r.source && (
        <div className="space-y-1 border-t border-line/70 pt-2 text-sm" data-testid="ps-report-compare">
          <p className="font-semibold text-muted">{t("report.compareTitle")}</p>
          {r.boldMissing && <p className="font-semibold text-[#8a6100] dark:text-sun" data-testid="ps-report-bold-missing">{t("report.boldMissing")}</p>}
          <p className={cn(r.markedNotInList?.length ? "font-semibold text-[#8a6100] dark:text-sun" : "text-muted")} data-testid="ps-report-marked-not-list">{r.markedNotInList?.length ? t("report.markedNotInList", { n: r.markedNotInList.length, list: r.markedNotInList.join(", ") }) : t("report.markedOk")}</p>
          <p className={cn(r.listNotMarked?.length ? "font-semibold text-[#8a6100] dark:text-sun" : "text-muted")} data-testid="ps-report-list-not-marked">{r.listNotMarked?.length ? t("report.listNotMarked", { n: r.listNotMarked.length, list: r.listNotMarked.join(", ") }) : t("report.listOk")}</p>
        </div>
      )}
    </div>
  );
}

/** Step 1: tick the sentences to keep, then approve the list. Nothing else is possible before the approval. */
function SentenceStep({ ex }: { ex: WExercise }) {
  const t = useTranslations("ps.wiz");
  const te = useTranslations("ps");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [sel, setSel] = useState<Record<string, boolean>>(() => Object.fromEntries(ex.items.map((i) => [i.id, i.selected])));
  const count = Object.values(sel).filter(Boolean).length;
  const editable = ex.status === "SELECTING";

  async function flip(id: string) {
    const next = !sel[id];
    setSel((s) => ({ ...s, [id]: next }));
    const r = await toggleItemAction(id, next);
    if (!r.ok) { setSel((s) => ({ ...s, [id]: !next })); toast.error(te(errKey(r) as never)); }
  }
  function confirm() {
    start(async () => {
      const r = await confirmSentencesAction(ex.id);
      if (r.ok) { toast.success(t("confirmed")); router.refresh(); } else toast.error(te(errKey(r) as never));
    });
  }
  return (
    <div className="space-y-4">
      <Report r={ex.report} />
      <section className="card p-5 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold">{t("sentences.title")}</h3>
          <span className={cn("text-sm font-bold", count > MAX_ITEMS ? "text-pink" : "text-muted")} data-testid="ps-count">{t("sentences.count", { n: count, max: MAX_ITEMS })}</span>
        </div>
        <ul className="space-y-2">
          {ex.items.map((i) => (
            <li key={i.id} className={cn("flex items-start gap-3 rounded-2xl p-3 ring-1 ring-line", sel[i.id] ? "bg-surface" : "bg-surface-2 opacity-60")}>
              {editable && <input type="checkbox" checked={!!sel[i.id]} onChange={() => void flip(i.id)} className="mt-1 h-5 w-5 accent-[rgb(var(--primary))]" aria-label={t("sentences.keep")} data-testid={`ps-keep-${i.order}`} />}
              <div className="min-w-0"><Highlighted text={i.sentence} marks={i.marks} /><p className="mt-1 text-xs text-muted">{[...new Set(i.marks.map((m) => m.word))].join(", ")}</p></div>
            </li>
          ))}
        </ul>
        {editable && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">{t("sentences.confirmHint")}</p>
            <Button type="button" loading={pending} disabled={count === 0 || count > MAX_ITEMS} onClick={confirm} data-testid="ps-confirm">{!pending && <Check className="h-5 w-5" />}{t("sentences.confirm")}</Button>
          </div>
        )}
      </section>
    </div>
  );
}

/** Step 2: Gemini makes the hero and the four variants of every sentence (this can take a minute). */
function VariantStep({ ex, keys }: { ex: WExercise; keys: Keys }) {
  const t = useTranslations("ps.wiz");
  const te = useTranslations("ps");
  const router = useRouter();
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | undefined>(ex.error || undefined);
  async function run() {
    setBusy(true); setError(undefined);
    const r = await makeVariantsAction(ex.id);
    setBusy(false);
    if (r.ok) { toast.success(t("variants.done")); router.refresh(); }
    else { const m = (r as { message?: string }).message; setError(`${te(errKey(r) as never)}${m ? ` (${m})` : ""}`); }
  }
  return (
    <div className="space-y-4">
      <Report r={ex.report} />
      <section className="card space-y-3 p-5 sm:p-6">
        <h3 className="text-lg font-semibold">{t("variants.title")}</h3>
        <p className="text-sm text-muted">{t("variants.text", { n: ex.items.length })}</p>
        {!keys.gemini && <p className="text-sm font-semibold text-pink" data-testid="ps-nokey">{te("err.noKey")}</p>}
        {error && <p role="alert" className="text-sm font-semibold text-pink" data-testid="ps-variants-error">{error}</p>}
        {busy && <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />{t("variants.wait")}</p>}
        <div className="flex justify-end"><Button type="button" loading={busy} disabled={!keys.gemini} onClick={() => void run()} data-testid="ps-variants">{!busy && <Sparkles className="h-5 w-5" />}{error ? t("variants.again") : t("variants.make")}</Button></div>
      </section>
    </div>
  );
}

function ImagesPanel({ ex, keys }: { ex: WExercise; keys: Keys }) {
  const t = useTranslations("ps.wiz");
  const te = useTranslations("ps");
  const router = useRouter();
  const all = [...ex.items.map((i) => i.sceneStatus), ...ex.items.flatMap((i) => i.options.map((o) => o.imageStatus))]; // 5 pictures per sentence
  const [p, setP] = useState({ done: all.filter((s) => s === "DONE").length, failed: all.filter((s) => s === "FAILED").length, total: all.length });
  const [running, setRunning] = useState(false), [note, setNote] = useState<string>();
  const stop = useRef(false);
  const complete = p.done === p.total;

  async function run(retry: boolean) {
    setRunning(true); stop.current = false; setNote(undefined);
    let first = retry;
    for (;;) {
      const r = await imageStepAction(ex.id, first);
      first = false;
      if (!r.ok) { setNote(te(errKey(r) as never)); break; }
      setP({ done: r.progress.done, failed: r.progress.failed, total: r.progress.total });
      if (r.stop === "quota") { setNote(t("images.quota")); break; }
      if (r.stop === "noKey") { setNote(te("err.noKey")); break; }
      if (r.stop === "done" || stop.current) break;
    }
    setRunning(false); router.refresh();
  }
  const left = p.total - p.done;
  return (
    <section className="card space-y-3 p-5 sm:p-6" data-testid="ps-images">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">{t("images.title")}</h3>
        <span className="font-display text-xl font-bold" data-testid="ps-progress">{t("images.progress", { done: p.done, total: p.total })}</span>
      </div>
      <div className="h-3 overflow-hidden rounded-full bg-line/70" role="progressbar" aria-valuemin={0} aria-valuemax={p.total} aria-valuenow={p.done}><div className="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none" style={{ width: `${p.total ? (p.done / p.total) * 100 : 0}%` }} /></div>
      {p.failed > 0 && <p className="text-sm font-semibold text-pink" data-testid="ps-failed">{t("images.failed", { n: p.failed })}</p>}
      {note && <p role="alert" className="text-sm font-semibold text-[#8a6100] dark:text-sun" data-testid="ps-images-note">{note}{left > 0 && ` ${t("images.left", { n: left })}`}</p>}
      {!keys.images && <p className="text-sm font-semibold text-pink">{te("err.noKey")}</p>}
      {ex.status === "DRAFT" && !complete && (
        <div className="flex flex-wrap justify-end gap-2">
          {running
            ? <Button type="button" variant="ghost" onClick={() => { stop.current = true; }} data-testid="ps-images-stop"><Square className="h-4 w-4" />{t("images.stop")}</Button>
            : <Button type="button" disabled={!keys.images} onClick={() => void run(p.failed > 0 || !!note)} data-testid="ps-images-go">{<Play className="h-5 w-5" />}{p.done === 0 && p.failed === 0 ? t("images.start") : t("images.resume")}</Button>}
          {running && <span className="flex items-center gap-2 text-sm text-muted"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />{t("images.working")}</span>}
        </div>
      )}
    </section>
  );
}

function OptionCard({ o, editable }: { o: WOption; editable: boolean }) {
  const t = useTranslations("ps.wiz");
  const te = useTranslations("ps");
  const router = useRouter();
  const [edit, setEdit] = useState(false), [text, setText] = useState(o.text), [busy, setBusy] = useState(false), [saving, setSaving] = useState(false);
  async function redraw() {
    setBusy(true);
    const r = await regenerateOptionAction(o.id);
    setBusy(false);
    if (r.ok) router.refresh(); else toast.error(te(errKey(r) as never));
  }
  async function save() {
    setSaving(true);
    const r = await editOptionAction(o.id, { text });
    setSaving(false);
    if (r.ok) { setEdit(false); router.refresh(); } else toast.error(te(errKey(r) as never));
  }
  return (
    <div className={cn("flex flex-col overflow-hidden rounded-2xl ring-2", o.isCorrect ? "ring-mint" : "ring-line")} data-testid={`ps-opt-${o.id}`}>
      <div className="relative aspect-square bg-surface-2">
        {o.imageStatus === "DONE"
          ? <img src={`/api/picture-story/image/${o.id}?v=${o.imageVersion}`} alt={o.text} className="h-full w-full object-cover" loading="lazy" />
          : <div className="grid h-full place-items-center p-3 text-center text-sm text-muted">{o.imageStatus === "FAILED" ? <span className="font-semibold text-pink">{t("images.optFailed")}{o.imageError ? `: ${o.imageError}` : ""}</span> : <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />{t("images.optPending")}</span>}</div>}
        <span className={cn("absolute left-2 top-2 rounded-full px-2 py-0.5 text-xs font-bold", o.isCorrect ? "bg-mint text-deep" : "bg-surface text-ink shadow-soft")}>{t(`kind.${o.kind}` as never)}</span>
      </div>
      <div className="space-y-2 p-3">
        {edit ? (
          <div className="space-y-2">
            <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={240} rows={3} className="w-full rounded-xl bg-surface-2 p-2 text-sm ring-1 ring-line" aria-label={t("option.text")} data-testid="ps-opt-text" />
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" className="!px-3 !py-1.5 !text-sm" onClick={() => { setEdit(false); setText(o.text); }}><X className="h-4 w-4" />{t("option.cancel")}</Button><Button type="button" loading={saving} className="!px-3 !py-1.5 !text-sm" onClick={() => void save()} data-testid="ps-opt-save">{t("option.save")}</Button></div>
          </div>
        ) : <p className="text-sm">{o.text}</p>}
        {!o.isCorrect && o.note && !edit && <p className="text-xs text-muted">{o.note}</p>}
        {editable && !edit && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setEdit(true)} className="inline-flex items-center gap-1 rounded-xl bg-surface-2 px-2.5 py-1.5 text-xs font-semibold ring-1 ring-line" data-testid={`ps-edit-${o.id}`}><Pencil className="h-3.5 w-3.5" />{t("option.edit")}</button>
            <button type="button" disabled={busy} onClick={() => void redraw()} className="inline-flex items-center gap-1 rounded-xl bg-surface-2 px-2.5 py-1.5 text-xs font-semibold ring-1 ring-line disabled:opacity-60" data-testid={`ps-redraw-${o.id}`}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" /> : <RefreshCw className="h-3.5 w-3.5" />}{t("option.redraw")}</button>
          </div>
        )}
      </div>
    </div>
  );
}

/** The big picture of a sentence (its own scene), shown above the four variants. */
function SceneCard({ i, editable }: { i: WItem; editable: boolean }) {
  const t = useTranslations("ps.wiz");
  const te = useTranslations("ps");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function redraw() {
    setBusy(true);
    const r = await regenerateSceneAction(i.id);
    setBusy(false);
    if (r.ok) router.refresh(); else toast.error(te(errKey(r) as never));
  }
  return (
    <div className="flex flex-col gap-2 overflow-hidden rounded-2xl ring-2 ring-primary sm:flex-row" data-testid={`ps-scene-${i.id}`}>
      <div className="aspect-[4/3] w-full bg-surface-2 sm:w-64 sm:shrink-0">
        {i.sceneStatus === "DONE"
          ? <img src={`/api/picture-story/hero/${i.id}?v=${i.sceneVersion}`} alt={i.sentence} className="h-full w-full object-cover" loading="lazy" />
          : <div className="grid h-full place-items-center p-3 text-center text-sm text-muted">{i.sceneStatus === "FAILED" ? <span className="font-semibold text-pink">{t("images.optFailed")}{i.sceneError ? `: ${i.sceneError}` : ""}</span> : <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />{t("images.optPending")}</span>}</div>}
      </div>
      <div className="flex flex-1 flex-col justify-between gap-2 p-3">
        <div><p className="text-xs font-bold uppercase tracking-wide text-primary">{t("review.scene")}</p><p className="mt-1 text-sm text-muted">{i.scenePrompt}</p></div>
        {editable && <div><button type="button" disabled={busy} onClick={() => void redraw()} className="inline-flex items-center gap-1 rounded-xl bg-surface-2 px-2.5 py-1.5 text-xs font-semibold ring-1 ring-line disabled:opacity-60" data-testid={`ps-redraw-scene-${i.id}`}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" /> : <RefreshCw className="h-3.5 w-3.5" />}{t("option.redraw")}</button></div>}
      </div>
    </div>
  );
}

function ReviewList({ ex }: { ex: WExercise }) {
  const t = useTranslations("ps.wiz");
  const editable = ex.status === "DRAFT";
  return (
    <div className="space-y-5" data-testid="ps-review">
      <section className="card p-5"><h3 className="text-lg font-semibold">{t("review.character")}</h3><p className="mt-1 text-sm text-muted">{ex.character}</p></section>
      {ex.items.map((i) => (
        <section key={i.id} className="card space-y-3 p-5" data-testid={`ps-item-${i.order}`}>
          <p className="text-sm font-bold text-muted">{t("review.sentence", { n: i.order + 1 })}</p>
          <Highlighted text={i.sentence} marks={i.marks} className="text-lg" />
          <SceneCard i={i} editable={editable} />
          <p className="text-sm text-muted">{i.question}</p>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{i.options.map((o) => <OptionCard key={o.id} o={o} editable={editable} />)}</div>
        </section>
      ))}
    </div>
  );
}

function PublishPanel({ ex, groups }: { ex: WExercise; groups: { id: string; name: string }[] }) {
  const t = useTranslations("ps.wiz");
  const te = useTranslations("ps");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [pick, setPick] = useState<string[]>(ex.groupIds);
  const ready = ex.items.every((i) => i.sceneStatus === "DONE" && i.options.length === 4 && i.options.every((o) => o.imageStatus === "DONE"));
  const published = ex.status === "PUBLISHED";
  const toggle = (id: string) => setPick((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  function go(fn: () => Promise<{ ok: boolean }>, okMsg: string) {
    start(async () => { const r = await fn(); if (r.ok) { toast.success(okMsg); router.refresh(); } else toast.error(te(errKey(r) as never)); });
  }
  return (
    <section className="card space-y-3 p-5 sm:p-6" data-testid="ps-publish">
      <h3 className="text-lg font-semibold">{published ? t("publish.published") : t("publish.title")}</h3>
      {published
        ? <p className="text-sm text-muted">{groups.filter((g) => ex.groupIds.includes(g.id)).map((g) => g.name).join(", ")}</p>
        : <>
            <p className="text-sm text-muted">{ready ? t("publish.text") : t("publish.notReady")}</p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {groups.map((g) => (
                <li key={g.id}><label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-surface-2 p-3 ring-1 ring-line"><input type="checkbox" checked={pick.includes(g.id)} onChange={() => toggle(g.id)} className="h-5 w-5 accent-[rgb(var(--primary))]" data-testid={`ps-group-${g.id}`} /><span className="font-semibold">{g.name}</span></label></li>
              ))}
            </ul>
          </>}
      <div className="flex flex-wrap justify-end gap-2">
        {published
          ? <Button type="button" variant="ghost" loading={pending} onClick={() => go(() => unpublishAction(ex.id), t("publish.unpublished"))} data-testid="ps-unpublish">{!pending && <Undo2 className="h-5 w-5" />}{t("publish.unpublish")}</Button>
          : <>
              <Button type="button" variant="ghost" disabled={pending} onClick={() => go(async () => { const r = await deleteExerciseAction(ex.id); if (r.ok) router.push("/admin/picture-story"); return r; }, t("publish.deleted"))}>{t("publish.delete")}</Button>
              <Button type="button" loading={pending} disabled={!ready || pick.length === 0} onClick={() => go(() => publishAction(ex.id, pick), t("publish.done"))} data-testid="ps-publish-go">{!pending && <Send className="h-5 w-5" />}{t("publish.go")}</Button>
            </>}
      </div>
    </section>
  );
}

export function ExerciseWizard({ ex, groups, keys }: { ex: WExercise; groups: { id: string; name: string }[]; keys: Keys }) {
  return (
    <div className="space-y-5" data-testid="ps-wizard" data-status={ex.status}>
      <Stepper status={ex.status} />
      {(ex.status === "SELECTING") && <SentenceStep ex={ex} />}
      {ex.status === "CONFIRMED" && <VariantStep ex={ex} keys={keys} />}
      {(ex.status === "DRAFT" || ex.status === "PUBLISHED") && (
        <>
          <ImagesPanel ex={ex} keys={keys} />
          <ReviewList ex={ex} />
          <PublishPanel ex={ex} groups={groups} />
        </>
      )}
    </div>
  );
}
