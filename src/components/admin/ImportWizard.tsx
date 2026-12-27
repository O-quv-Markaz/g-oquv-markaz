"use client";

import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, ShieldAlert, Upload } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Link, useRouter } from "@/i18n/navigation";
import type { OverCapacity } from "@/lib/import-core";
import type { Preview, PreviewRow } from "@/lib/import-db";
import { formatUzPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { ConfirmDialog, Section } from "./common";

type Tab = "all" | "READY" | "ERROR" | "DUPLICATE";
interface Done { created: number; skipped: number; parentsCreated: number; parentsLinked: number; overCapacity: OverCapacity[]; batchId: string; credentials: { fileName: string; base64: string } }

const tone: Record<string, string> = {
  READY: "bg-mint/25 text-[#058a68] dark:text-mint", ERROR: "bg-pink/15 text-[#c22f58] dark:text-pink", DUPLICATE: "bg-sun/35 text-[#8a6100] dark:text-sun",
};

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function base64Blob(b64: string) {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

/** One table row (a module-level component, never defined inside another). */
function PreviewLine({ r, status, reason }: { r: PreviewRow; status: string; reason: string }) {
  return (
    <tr className="border-t border-line/70 align-top" data-testid={`imp-row-${r.rowNo}`} data-status={r.status}>
      <td className="px-3 py-2 text-muted">{r.rowNo}</td>
      <td className="px-3 py-2"><span className={cn("whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold", tone[r.status])}>{status}</span></td>
      <td className="px-3 py-2 font-semibold">{r.name || "—"}</td>
      <td className="whitespace-nowrap px-3 py-2">{r.phone ? formatUzPhone(r.phone) : "—"}</td>
      <td className="px-3 py-2">{r.group ?? "—"}</td>
      <td className="px-3 py-2 text-sm">{reason || "—"}</td>
    </tr>
  );
}

export function ImportWizard() {
  const t = useTranslations("imp");
  const tr = useTranslations("imp.reason");
  const locale = useLocale();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<"" | "check" | "import" | "errors">("");
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [tab, setTab] = useState<Tab>("all");
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState<Done | null>(null);

  const errText = (code: string, missing?: string[]) => {
    const key = ["forbidden", "tooBig", "empty", "badType", "badFile", "missingColumns", "tooManyRows", "rateLimited"].includes(code) ? code : "generic";
    return t(`err.${key}` as never, { cols: (missing ?? []).map((m) => t(`file.col.${m}` as never)).join(", "), size: 2, rows: 1000 } as never);
  };
  const post = (mode: string) => {
    const fd = new FormData();
    fd.set("file", file!); fd.set("mode", mode); fd.set("locale", locale);
    return fetch("/api/import/students", { method: "POST", body: fd, credentials: "same-origin" });
  };
  const reset = () => { setFile(null); setPreview(null); setError(null); setDone(null); setTab("all"); if (input.current) input.current.value = ""; };

  async function check() {
    if (!file || busy) return;
    setBusy("check"); setError(null); setPreview(null);
    try {
      const res = await post("preview");
      const j = await res.json().catch(() => null);
      if (!j?.ok) setError(errText(j?.code ?? "generic", j?.missing));
      else { setPreview(j.preview); setTab("all"); }
    } catch { setError(errText("generic")); } finally { setBusy(""); }
  }
  async function downloadErrors() {
    if (!file || busy) return;
    setBusy("errors");
    try {
      const res = await post("errors");
      if (!res.ok) { toast.error(errText("generic")); return; }
      download(`${t("file.errorsFileName")}.xlsx`, await res.blob());
    } catch { toast.error(errText("generic")); } finally { setBusy(""); }
  }
  async function run() {
    if (!file || busy) return;
    setConfirm(false); setBusy("import"); setError(null);
    try {
      const res = await post("import");
      const j = await res.json().catch(() => null);
      if (!j?.ok) { setError(errText(j?.code ?? "generic", j?.missing)); return; }
      setDone(j as Done);
      download(j.credentials.fileName, base64Blob(j.credentials.base64)); // the passwords exist only in this response
      router.refresh();
    } catch { setError(errText("generic")); } finally { setBusy(""); }
  }

  const s = preview?.summary;
  const rows = preview ? preview.rows.filter((r) => tab === "all" || r.status === tab) : [];
  const reasonOf = (r: PreviewRow) => [...r.errors, ...r.warnings].map((c) => tr(c as never)).join("; ");

  if (done) {
    return (
      <div className="space-y-5" data-testid="imp-done">
        <Section title={t("done.title")}>
          <p className="flex items-center gap-2 text-lg font-semibold text-[#058a68] dark:text-mint"><CheckCircle2 className="h-6 w-6" />{t("done.created", { n: done.created })}</p>
          <p className="mt-1 text-muted">{t("done.skipped", { n: done.skipped })}</p>
          {(done.parentsCreated > 0 || done.parentsLinked > 0) && <p className="mt-1 text-muted">{t("done.parents", { created: done.parentsCreated, linked: done.parentsLinked })}</p>}
          {done.overCapacity.length > 0 && (
            <ul className="mt-3 space-y-1 rounded-2xl bg-sun/20 p-3 text-sm font-semibold" data-testid="imp-over">
              {done.overCapacity.map((g) => <li key={g.groupId} className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{t("done.over", { group: g.name, capacity: g.capacity, active: g.active, adding: g.adding })}</li>)}
            </ul>
          )}
        </Section>
        <Section title={t("done.credTitle")}>
          <p className="flex items-start gap-2 rounded-2xl bg-pink/10 p-3 text-sm font-semibold text-pink"><ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />{t("done.credWarn")}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" onClick={() => download(done.credentials.fileName, base64Blob(done.credentials.base64))} data-testid="imp-cred"><Download className="h-5 w-5" />{t("done.download")}</Button>
            <Link href="/admin/students" className="inline-flex items-center rounded-2xl bg-surface-2 px-5 py-3 font-display font-semibold ring-1 ring-line hover:bg-primary/10">{t("done.toStudents")}</Link>
            <Button type="button" variant="ghost" onClick={reset} data-testid="imp-again">{t("done.again")}</Button>
          </div>
        </Section>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <Section title={t("upload.title")}>
        <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-muted"><li>{t("upload.step1")}</li><li>{t("upload.step2")}</li><li>{t("upload.step3")}</li></ol>
        <div className="flex flex-wrap items-center gap-3">
          <a href={`/api/import/template?locale=${locale}`} className="inline-flex items-center gap-2 rounded-2xl bg-surface-2 px-4 py-3 font-display font-semibold ring-1 ring-line hover:bg-primary/10" data-testid="imp-template"><FileSpreadsheet className="h-5 w-5 text-primary" />{t("upload.template")}</a>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-primary/10 px-4 py-3 font-display font-semibold text-primary hover:bg-primary/20">
            <Upload className="h-5 w-5" />{file ? file.name : t("upload.choose")}
            <input ref={input} type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" data-testid="imp-file"
              onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); setError(null); }} />
          </label>
          <Button type="button" onClick={check} disabled={!file || !!busy} data-testid="imp-check">{busy === "check" && <Loader2 className="h-5 w-5 animate-spin" />}{busy === "check" ? t("upload.checking") : t("upload.check")}</Button>
        </div>
        <p className="mt-3 text-sm text-muted">{t("upload.limits", { size: 2, rows: 1000 })}</p>
        {error && <p role="alert" className="mt-3 rounded-2xl bg-pink/10 p-3 font-semibold text-pink" data-testid="imp-error">{error}</p>}
      </Section>

      {preview && s && (
        <Section title={t("preview.title", { name: preview.fileName })} className="overflow-hidden">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="imp-summary">
            {([["total", s.total, ""], ["ready", s.ready, tone.READY], ["errors", s.errors, tone.ERROR], ["duplicates", s.duplicates, tone.DUPLICATE]] as const).map(([k, n, c]) => (
              <div key={k} className={cn("rounded-2xl p-3 text-center", c || "bg-surface-2")} data-testid={`imp-sum-${k}`}><p className="font-display text-3xl font-bold">{n}</p><p className="text-sm">{t(`preview.${k}` as never)}</p></div>
            ))}
          </div>
          {preview.samples > 0 && <p className="mt-3 text-sm text-muted">{t("preview.samples", { n: preview.samples })}</p>}
          {preview.unknownColumns.length > 0 && <p className="mt-3 flex items-start gap-2 rounded-2xl bg-sun/20 p-3 text-sm font-semibold" data-testid="imp-unknown"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{t("preview.unknown", { cols: preview.unknownColumns.join(", ") })}</p>}
          {preview.overCapacity.length > 0 && (
            <ul className="mt-3 space-y-1 rounded-2xl bg-sun/20 p-3 text-sm font-semibold" data-testid="imp-over-preview">
              {preview.overCapacity.map((g) => <li key={g.groupId} className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{t("done.over", { group: g.name, capacity: g.capacity, active: g.active, adding: g.adding })}</li>)}
            </ul>
          )}
          <div role="tablist" className="mt-4 flex gap-2 overflow-x-auto pb-1">
            {(["all", "READY", "ERROR", "DUPLICATE"] as const).map((k) => (
              <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`imp-tab-${k}`}
                className={cn("min-h-11 shrink-0 rounded-2xl px-4 py-2 font-display text-sm font-semibold ring-1", tab === k ? "bg-primary text-white ring-primary" : "bg-surface-2 ring-line hover:bg-primary/10")}>{t(`preview.tab.${k}` as never)}</button>
            ))}
          </div>
          <div className="mt-3 max-h-[28rem] overflow-auto rounded-2xl ring-1 ring-line">
            <table className="w-full min-w-[40rem] text-left text-sm" data-testid="imp-table">
              <thead className="sticky top-0 bg-surface-2"><tr>{(["row", "status", "name", "phone", "group", "reason"] as const).map((h) => <th key={h} className="px-3 py-2 font-display font-semibold">{t(`preview.col.${h}` as never)}</th>)}</tr></thead>
              <tbody>{rows.map((r) => <PreviewLine key={r.rowNo} r={r} status={t(`preview.st.${r.status}` as never)} reason={reasonOf(r)} />)}</tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button type="button" onClick={() => setConfirm(true)} disabled={s.ready === 0 || !!busy} data-testid="imp-run">{busy === "import" && <Loader2 className="h-5 w-5 animate-spin" />}{t("preview.run", { n: s.ready })}</Button>
            {s.errors + s.duplicates > 0 && <Button type="button" variant="ghost" onClick={downloadErrors} disabled={!!busy} data-testid="imp-errors"><Download className="h-5 w-5" />{t("preview.errorsFile")}</Button>}
            <Button type="button" variant="ghost" onClick={reset}>{t("preview.other")}</Button>
          </div>
          {s.errors + s.duplicates > 0 && <p className="mt-2 text-sm text-muted">{t("preview.fixHint")}</p>}
        </Section>
      )}

      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} title={t("confirm.title")} text={t("confirm.text", { add: s?.ready ?? 0, skip: (s?.errors ?? 0) + (s?.duplicates ?? 0) })} confirmLabel={t("confirm.go")} onConfirm={run} />
    </div>
  );
}
