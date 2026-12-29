"use client";

import { AlertTriangle, CheckCircle2, FileText, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Field, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import { DOCX_PICK_MAX_BYTES, StripError, formatSize, stripDocx } from "@/lib/docx-strip";
import type { DocxReport } from "@/lib/picture-db-types";

/** The main way to bring a book in: ONE .docx with all the units. Only the text is saved; the file itself is not. */
export function DocxImport() {
  const t = useTranslations("ps.docx");
  const te = useTranslations("ps");
  const router = useRouter();
  const pick = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [book, setBook] = useState(""), [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  const [report, setReport] = useState<DocxReport | null>(null);
  const [seen, setSeen] = useState<string[]>([]);
  const [stage, setStage] = useState<"cleaning" | "sending" | null>(null);
  const [sizes, setSizes] = useState<{ before: number; after: number; removed: number } | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined); setReport(null); setSizes(null); setSeen([]);
    const n = Number(book);
    if (!file) { setError(t("noFile")); return; }
    if (!Number.isInteger(n) || n < 1 || n > 99) { setError(t("badNumber")); return; }
    if (file.size > DOCX_PICK_MAX_BYTES) { setError(t("err.tooBigPick", { size: formatSize(DOCX_PICK_MAX_BYTES) })); return; }
    setBusy(true);
    try {
      // 1) in this browser: the pictures, embedded objects and fonts are taken out (the text, tables and bold marks stay). If that fails nothing is sent.
      setStage("cleaning");
      let clean;
      try { clean = await stripDocx(await file.arrayBuffer()); }
      catch (err) { setError(t(`err.${err instanceof StripError ? err.code : "failed"}` as never)); return; }
      setSizes({ before: clean.before, after: clean.after, removed: clean.removed });
      // 2) only the small, cleaned file goes to the server
      setStage("sending");
      const fd = new FormData();
      fd.set("file", new File([clean.bytes as BlobPart], file.name, { type: file.type })); fd.set("number", String(n)); if (title.trim()) fd.set("title", title.trim());
      const res = await fetch("/api/picture-story/docx", { method: "POST", body: fd });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; code?: string; detail?: string; report?: DocxReport };
      if (j.ok && j.report) { setReport(j.report); router.refresh(); }
      else { setError(te(`err.${j.code ?? "failed"}` as never)); if (j.code === "noUnits" && j.detail) setSeen(j.detail.split("\n").filter(Boolean).slice(0, 10)); }
    } catch { setError(te("err.failed")); }
    finally { setBusy(false); setStage(null); }
  }

  return (
    <form onSubmit={send} className="card space-y-4 p-5 sm:p-6" data-testid="ps-docx">
      <div>
        <h2 className="flex items-center gap-2 text-xl font-semibold"><FileText className="h-5 w-5 text-primary" />{t("title")}</h2>
        <p className="mt-1 text-sm text-muted">{t("hint")}</p>
      </div>
      <Field label={t("file")} htmlFor="ps-docx-file">
        <input ref={pick} id="ps-docx-file" type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full rounded-2xl bg-surface-2 px-4 py-3 text-sm ring-1 ring-line file:mr-3 file:rounded-xl file:border-0 file:bg-primary file:px-3 file:py-1.5 file:font-semibold file:text-white" data-testid="ps-docx-file" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("book")} htmlFor="ps-docx-book" hint={t("bookHint")}><TextInput id="ps-docx-book" inputMode="numeric" value={book} maxLength={2} onChange={(e) => setBook(e.target.value)} data-testid="ps-docx-book" /></Field>
        <Field label={t("bookTitle")} htmlFor="ps-docx-title" optional><TextInput id="ps-docx-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} data-testid="ps-docx-title" /></Field>
      </div>
      {file && <p className="text-sm text-muted" data-testid="ps-docx-picked">{file.name} · {formatSize(file.size)}</p>}
      {stage && <p className="text-sm font-semibold" role="status" data-testid="ps-docx-stage">{t(stage === "cleaning" ? "cleaning" : "sending")}</p>}
      {sizes && <p className="text-sm font-semibold text-[#058a68] dark:text-mint" data-testid="ps-docx-sizes">{t("sizes", { before: formatSize(sizes.before), after: formatSize(sizes.after), n: sizes.removed })}</p>}
      {error && <p role="alert" className="text-sm font-semibold text-pink" data-testid="ps-docx-error">{error}</p>}
      {seen.length > 0 && (
        <div className="rounded-2xl bg-surface-2 p-3 text-sm ring-1 ring-line" data-testid="ps-docx-seen">
          <p className="mb-1 font-semibold">{t("seenTitle")}</p>
          <ol className="list-decimal space-y-0.5 pl-5 font-mono text-xs">{seen.map((x, i) => <li key={i} className="break-words">{x}</li>)}</ol>
          <p className="mt-2 text-muted">{t("seenLegend")}</p>
        </div>
      )}
      <div className="flex justify-end"><Button type="submit" loading={busy} data-testid="ps-docx-go">{!busy && <Upload className="h-5 w-5" />}{t("go")}</Button></div>
      {report && <ReportView r={report} />}
    </form>
  );
}

/** The import report: how many units, how many words in each, whether there is a story, and which unit has what shortage. */
function ReportView({ r }: { r: DocxReport }) {
  const t = useTranslations("ps.docx");
  const tf = t as unknown as (key: string, values?: Record<string, number>) => string; // the key is built from the issue code
  const saved = r.units.filter((u) => u.saved);
  return (
    <section className="space-y-3 border-t border-line/70 pt-4" data-testid="ps-docx-report" aria-live="polite">
      <h3 className="flex items-center gap-2 text-lg font-semibold">{r.problems === 0 ? <CheckCircle2 className="h-5 w-5 text-mint" /> : <AlertTriangle className="h-5 w-5 text-[#8a6100] dark:text-sun" />}{t("report.title")}</h3>
      <p className="text-sm" data-testid="ps-docx-summary">{t("report.summary", { units: saved.length, words: r.totalWords, sentences: r.totalSentences })}</p>
      {r.missingUnits.length > 0 && <p className="text-sm font-semibold text-[#8a6100] dark:text-sun" data-testid="ps-docx-missing">{t("report.missingUnits", { list: r.missingUnits.join(", ") })}</p>}
      <div className="overflow-x-auto rounded-2xl ring-1 ring-line">
        <table className="w-full min-w-[34rem] text-left text-sm">
          <thead className="bg-surface-2 text-muted"><tr><th className="p-2">{t("report.unit")}</th><th className="p-2">{t("report.words")}</th><th className="p-2">{t("report.story")}</th><th className="p-2">{t("report.bold")}</th><th className="p-2">{t("report.notes")}</th></tr></thead>
          <tbody>
            {r.units.map((u, i) => (
              <tr key={`${u.unit}-${i}`} className="border-t border-line/70" data-testid={`ps-docx-unit-${u.unit}`}>
                <td className="p-2 font-semibold">{u.unit}{u.replaced && <span className="ml-1 text-xs font-normal text-muted">({t("report.replaced")})</span>}</td>
                <td className="p-2">{u.words}</td>
                <td className="p-2">{u.hasStory ? t("report.storyYes", { n: u.sentences }) : t("report.storyNo")}</td>
                <td className="p-2">{u.boldWords}</td>
                <td className="p-2 text-[#8a6100] dark:text-sun">{u.issues.map((x) => tf(`issue.${x.code}`, { n: x.n ?? 0, unit: u.unit })).join(" · ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
