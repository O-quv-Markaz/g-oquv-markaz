"use client";

import { Download, FileUp, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { importQuestionsAction } from "@/app/actions/games";
import type { ImportReport } from "@/lib/game-db";
import { IMPORT_MAX_BYTES, SAMPLE_CSV } from "@/lib/game-import";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useRouter } from "@/i18n/navigation";

/** "Import": pick a CSV, see how many rows are fine and which lines are wrong, then save the good ones. */
export type ImportRunner = (csv: string, commit: boolean) => Promise<ImportReport>;
/** `runner` = the offline app (the file is read and saved in the browser); without it the server action is used. */
export function QuestionImport({ runner, onDone }: { runner?: ImportRunner; onDone?: () => void } = {}) {
  const t = useTranslations("games");
  const tf = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState<string | null>(null), [name, setName] = useState("");
  const [report, setReport] = useState<ImportReport | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string>();

  const close = () => { setOpen(false); setCsv(null); setReport(null); setError(undefined); setName(""); };
  async function pick(f: File | undefined) {
    setReport(null); setError(undefined); setCsv(null);
    if (!f) return;
    if (f.size > IMPORT_MAX_BYTES) { setError(t("import.err.tooLarge")); return; }
    const text = await f.text();
    setName(f.name); setCsv(text);
    await run(text, false);
  }
  async function run(text: string, commit: boolean) {
    setBusy(true);
    const r = runner ? await runner(text, commit) : await importQuestionsAction(text, commit);
    setBusy(false);
    setReport(r);
    if (!r.ok) setError(tf(`import.err.${r.code}`, { cols: r.missing?.join(", ") ?? "" }));
    else { setError(undefined); if (r.committed) { toast.success(t("import.done", { n: r.created })); if (onDone) onDone(); else router.refresh(); } }
  }
  function sample() {
    const url = URL.createObjectURL(new Blob(["\uFEFF", SAMPLE_CSV], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "questions-sample.csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const ok = report?.ok ? report : null;
  return (
    <>
      <Button type="button" variant="ghost" onClick={() => setOpen(true)} data-testid="game-import-open"><Upload className="h-4 w-4" aria-hidden />{t("import.button")}</Button>
      <Modal open={open} onClose={close} title={t("import.title")} wide>
        <div className="space-y-4" data-testid="game-import">
          <p className="text-sm text-muted">{t("import.format")}</p>
          <code className="block overflow-x-auto rounded-xl bg-surface-2 p-3 text-xs">category, level, question, answer, options, difficulty</code>
          <p className="text-xs text-muted">{t("import.formatHint")}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="ghost" onClick={sample} data-testid="game-import-sample"><Download className="h-4 w-4" aria-hidden />{t("import.sample")}</Button>
            <Button type="button" variant="sun" onClick={() => file.current?.click()} data-testid="game-import-pick"><FileUp className="h-4 w-4" aria-hidden />{t("import.pick")}</Button>
            <input ref={file} type="file" accept=".csv,text/csv" className="sr-only" data-testid="game-import-file" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
          {name && <p className="text-sm font-semibold">{name}</p>}
          {error && <p role="alert" className="rounded-xl bg-pink/10 p-3 font-semibold text-pink" data-testid="game-import-error">{error}</p>}
          {ok && (
            <div className="space-y-3" data-testid="game-import-report">
              <ul className="grid gap-2 sm:grid-cols-3">
                <li className="rounded-xl bg-mint/20 p-3"><b data-testid="game-import-valid">{ok.valid}</b> {t("import.valid")}</li>
                <li className="rounded-xl bg-sun/25 p-3"><b data-testid="game-import-dups">{ok.duplicates.length}</b> {t("import.duplicates")}</li>
                <li className="rounded-xl bg-pink/15 p-3"><b data-testid="game-import-errs">{ok.errors.length}</b> {t("import.errors")}</li>
              </ul>
              {ok.newCategories.length > 0 && <p className="text-sm">{t("import.newCategories")}: <b>{ok.newCategories.join(", ")}</b></p>}
              {ok.errors.length > 0 && (
                <div className="max-h-56 overflow-auto rounded-xl ring-1 ring-line">
                  <table className="w-full text-left text-sm" data-testid="game-import-error-rows">
                    <thead><tr className="bg-surface-2"><th className="p-2">{t("import.line")}</th><th className="p-2">{t("import.reason")}</th><th className="p-2">{t("bank.question")}</th></tr></thead>
                    <tbody>{ok.errors.map((e) => <tr key={`${e.line}-${e.code}`}><td className="p-2 font-bold">{e.line}</td><td className="p-2">{tf(`import.rowErr.${e.code}`)}</td><td className="p-2 text-muted">{e.text}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
              {ok.errors.length > 0 && <p className="text-xs text-muted">{t("import.skipped")}</p>}
              {ok.committed
                ? <Button type="button" onClick={close} data-testid="game-import-close">{t("import.close")}</Button>
                : <Button type="button" loading={busy} disabled={ok.valid === 0 || csv === null} onClick={() => csv && void run(csv, true)} data-testid="game-import-go">{t("import.go", { n: ok.valid })}</Button>}
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
