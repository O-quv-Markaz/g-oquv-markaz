"use client";

import { Camera, CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Field, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import { checkRanges, parsePageRange, OCR_MAX_PAGES, type PageRange } from "@/lib/picture-ocr";
import { openPdf, renderPageJpeg, type OpenPdf } from "@/lib/picture-ocr-client";
import { joinPages, readPagesWithTesseract, stopScanWorker, type ScanProgress } from "@/lib/picture-scan-client";

type PartState = { status: "idle" | "working" | "done" | "failed"; text?: string; count?: number };
interface Job { part: "words" | "story"; range: PageRange; pictures?: Blob[]; text?: string }

/**
 * Scanned book: the admin gives the book and unit numbers and TWO page ranges (the WORD LIST pages and the story pages, at most 10 pages together).
 * This browser turns those pages into pictures and sends them; the PDF is not uploaded. Each part is read separately and can be tried again on its own.
 */
export function OcrPanel({ file: initial, onClose }: { file: File | null; onClose?: () => void }) {
  const t = useTranslations("ps.ocr");
  const te = useTranslations("ps");
  const router = useRouter();
  const pick = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(initial);
  const [book, setBook] = useState(""), [title, setTitle] = useState(""), [unit, setUnit] = useState(""), [words, setWords] = useState(""), [story, setStory] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  const [gemini, setGemini] = useState(false); // default: Tesseract in this browser. Gemini vision stays as the other way.
  const [parts, setParts] = useState<Record<"words" | "story", PartState>>({ words: { status: "idle" }, story: { status: "idle" } });
  const jobs = useRef<Partial<Record<"words" | "story", Job>>>({});
  const doc = useRef<OpenPdf | null>(null);
  const meta = useRef<{ number: number; unit: number; title: string }>({ number: 0, unit: 0, title: "" });
  const set = (part: "words" | "story", s: PartState) => setParts((p) => ({ ...p, [part]: s }));

  useEffect(() => () => { void doc.current?.destroy(); void stopScanWorker(); }, []);

  const progressText = (p: ScanProgress) => p.kind === "loading" ? t("loadingEngine", { percent: p.percent }) : t("readingPage", { index: p.index, total: p.total, page: p.page, percent: p.percent });

  const errText = (code: string | undefined) => te(`err.${code ?? "failed"}` as never);

  async function sendPart(part: "words" | "story") {
    const job = jobs.current[part]!;
    set(part, { status: "working", text: t("rendering", { n: 0, total: job.range.count }) });
    try {
      if (!gemini) {
        // the default way: Tesseract reads the pages in this browser; only the text goes to the server
        if (job.text === undefined) {
          const texts = await readPagesWithTesseract(doc.current!, job.range.from, job.range.to, (p) => set(part, { status: "working", text: progressText(p) }));
          job.text = joinPages(job.range.from, texts);
        }
        set(part, { status: "working", text: t("splitting") });
        const fd = new FormData();
        fd.set("number", String(meta.current.number)); fd.set("unit", String(meta.current.unit)); fd.set("part", part);
        fd.set("from", String(job.range.from)); fd.set("to", String(job.range.to)); if (meta.current.title) fd.set("title", meta.current.title);
        fd.set("text", job.text);
        const res = await fetch("/api/picture-story/ocr", { method: "POST", body: fd });
        const j = (await res.json().catch(() => ({}))) as { ok?: boolean; code?: string; detail?: string; count?: number; low?: boolean; title?: string };
        if (j.ok) {
          set(part, { status: "done", count: j.count, text: [t(part === "words" ? "doneWords" : "doneStory", { n: j.count ?? 0 }), part === "story" && j.title ? t("storyTitleFound", { title: j.title }) : "", j.low ? t("lowCount") : "", t("checkText")].filter(Boolean).join(" ") });
          return true;
        }
        set(part, { status: "failed", text: `${errText(j.code ?? "failed")}${j.detail ? ` — ${t("reason", { text: j.detail })}` : ""}` });
        return false;
      }
      if (!job.pictures) {
        const pics: Blob[] = [];
        for (let n = job.range.from; n <= job.range.to; n++) {
          pics.push(await renderPageJpeg(doc.current!, n));
          set(part, { status: "working", text: t("rendering", { n: pics.length, total: job.range.count }) });
        }
        job.pictures = pics;
      }
      set(part, { status: "working", text: t("reading") });
      const fd = new FormData();
      fd.set("number", String(meta.current.number)); fd.set("unit", String(meta.current.unit)); fd.set("part", part);
      fd.set("from", String(job.range.from)); fd.set("to", String(job.range.to)); if (meta.current.title) fd.set("title", meta.current.title);
      job.pictures.forEach((b, i) => fd.append("page", b, `p${job.range.from + i}.jpg`));
      const res = await fetch("/api/picture-story/ocr", { method: "POST", body: fd });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; code?: string; detail?: string; count?: number; warnings?: { page: number; kind: string }[] };
      if (!j.ok && !j.code) { j.code = "failed"; j.detail = `HTTP ${res.status}`; }
      if (j.ok) {
        job.pictures = undefined; // the page pictures are not needed any more
        set(part, { status: "done", count: j.count, text: [t(part === "words" ? "doneWords" : "doneStory", { n: j.count ?? 0 }), ...(j.warnings ?? []).map((w) => t("looksLike", { page: w.page, kind: w.kind }))].filter(Boolean).join(" ") });
        return true;
      }
      set(part, { status: "failed", text: `${errText(j.code)}${j.detail ? ` — ${t("reason", { text: j.detail })}` : ""}` });
    } catch { set(part, { status: "failed", text: te("err.failed") }); }
    return false;
  }

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    const nb = Number(book), nu = Number(unit);
    if (!file) { setError(te("err.noFile")); return; }
    if (!Number.isInteger(nb) || nb < 1 || nb > 99 || !Number.isInteger(nu) || nu < 1 || nu > 99) { setError(t("badNumbers")); return; }
    setBusy(true);
    try {
      doc.current?.destroy(); doc.current = await openPdf(file);
      const w = parsePageRange(words, doc.current.numPages), s = parsePageRange(story, doc.current.numPages);
      if (!w.ok) { setError(`${t("wordsPages")}: ${t(`range.${w.code}` as never)}`); return; }
      if (!s.ok) { setError(`${t("storyPages")}: ${t(`range.${s.code}` as never)}`); return; }
      const c = checkRanges(w, s);
      if (!c.ok) { setError(t(`range.${c.code}` as never)); return; }
      meta.current = { number: nb, unit: nu, title: title.trim() };
      jobs.current = { words: { part: "words", range: w }, story: { part: "story", range: s } };
      setParts({ words: { status: "idle" }, story: { status: "idle" } });
      const a = await sendPart("words");
      const b = await sendPart("story"); // a separate call: the two parts are never mixed
      if (a && b) router.refresh();
    } catch { setError(t("badPdf")); }
    finally { setBusy(false); }
  }

  async function retry(part: "words" | "story") {
    setBusy(true);
    const ok = await sendPart(part);
    setBusy(false);
    if (ok) router.refresh();
  }

  return (
    <form onSubmit={start} className="card space-y-4 p-5 sm:p-6" data-testid="ps-ocr">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="flex items-center gap-2 text-xl font-semibold"><Camera className="h-5 w-5 text-primary" />{t("title")}</h2><p className="mt-1 text-sm text-muted">{t("hint", { max: OCR_MAX_PAGES })}</p><p className="mt-1 text-sm text-muted">{t("tesseractHint")}</p></div>
        {onClose && <Button type="button" variant="ghost" className="!px-3 !py-1.5 !text-sm" onClick={onClose}>{t("close")}</Button>}
      </div>
      <Field label={t("file")} htmlFor="ps-ocr-file">
        <input ref={pick} id="ps-ocr-file" type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full rounded-2xl bg-surface-2 px-4 py-3 text-sm ring-1 ring-line file:mr-3 file:rounded-xl file:border-0 file:bg-primary file:px-3 file:py-1.5 file:font-semibold file:text-white" data-testid="ps-ocr-file" />
      </Field>
      {file && <p className="text-sm text-muted" data-testid="ps-ocr-picked">{file.name}</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label={t("book")} htmlFor="ps-ocr-book"><TextInput id="ps-ocr-book" inputMode="numeric" value={book} maxLength={2} onChange={(e) => setBook(e.target.value)} data-testid="ps-ocr-book" /></Field>
        <Field label={t("unit")} htmlFor="ps-ocr-unit"><TextInput id="ps-ocr-unit" inputMode="numeric" value={unit} maxLength={2} onChange={(e) => setUnit(e.target.value)} data-testid="ps-ocr-unit" /></Field>
        <Field label={t("bookTitle")} htmlFor="ps-ocr-title" optional><TextInput id="ps-ocr-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} data-testid="ps-ocr-title" /></Field>
        <Field label={t("wordsPages")} htmlFor="ps-ocr-words" hint={t("example", { v: "8-9" })}><TextInput id="ps-ocr-words" value={words} maxLength={9} onChange={(e) => setWords(e.target.value)} data-testid="ps-ocr-words" /></Field>
        <Field label={t("storyPages")} htmlFor="ps-ocr-story" hint={t("example", { v: "12" })}><TextInput id="ps-ocr-story" value={story} maxLength={9} onChange={(e) => setStory(e.target.value)} data-testid="ps-ocr-story" /></Field>
      </div>
      <label className="flex items-start gap-2 text-sm" htmlFor="ps-ocr-gemini">
        <input id="ps-ocr-gemini" type="checkbox" checked={gemini} onChange={(e) => setGemini(e.target.checked)} className="mt-1 h-4 w-4 accent-primary" data-testid="ps-ocr-gemini" />
        <span><b>{t("useGemini")}</b> <span className="text-muted">{t("geminiHint")}</span></span>
      </label>
      {error && <p role="alert" className="text-sm font-semibold text-pink" data-testid="ps-ocr-error">{error}</p>}
      <ul className="space-y-2" aria-live="polite">
        {(["words", "story"] as const).map((k) => parts[k].status !== "idle" && (
          <li key={k} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-2 p-3 ring-1 ring-line" data-testid={`ps-ocr-${k}-state`} data-status={parts[k].status}>
            <span className="flex items-center gap-2 text-sm">
              {parts[k].status === "working" && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
              {parts[k].status === "done" && <CheckCircle2 className="h-4 w-4 text-mint" />}
              <b>{t(k === "words" ? "wordsPages" : "storyPages")}:</b> <span className={parts[k].status === "failed" ? "font-semibold text-pink" : ""}>{parts[k].text}</span>
            </span>
            {parts[k].status === "failed" && <Button type="button" variant="ghost" className="!px-3 !py-1.5 !text-sm" disabled={busy} onClick={() => void retry(k)} data-testid={`ps-ocr-${k}-retry`}><RefreshCw className="h-4 w-4" />{t("retry")}</Button>}
          </li>
        ))}
      </ul>
      <div className="flex justify-end"><Button type="submit" loading={busy} data-testid="ps-ocr-go">{!busy && <Camera className="h-5 w-5" />}{t("go")}</Button></div>
    </form>
  );
}
