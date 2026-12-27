"use client";

import { FileUp, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Field, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";

/** The admin picks a book PDF. The server reads its text and cuts it into units; a scanned PDF gets a clear error. */
export function BookUpload() {
  const t = useTranslations("ps");
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string>();

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const f = file.current?.files?.[0];
    if (!f) { setError(t("err.noFile")); return; }
    setBusy(true); setError(undefined);
    try {
      const fd = new FormData(); fd.set("file", f); fd.set("title", title);
      const res = await fetch("/api/picture-story/books", { method: "POST", body: fd });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; code?: string; units?: number };
      if (j.ok) { toast.success(t("upload.done", { n: j.units ?? 0 })); setTitle(""); if (file.current) file.current.value = ""; router.refresh(); }
      else setError(t(`err.${j.code ?? "failed"}` as never));
    } catch { setError(t("err.failed")); }
    finally { setBusy(false); }
  }

  return (
    <form onSubmit={send} className="card space-y-4 p-5 sm:p-6" data-testid="ps-upload">
      <h2 className="text-xl font-semibold">{t("upload.title")}</h2>
      <p className="text-sm text-muted">{t("upload.hint")}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("upload.name")} htmlFor="ps-title" optional><TextInput id="ps-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} data-testid="ps-title" /></Field>
        <Field label={t("upload.file")} htmlFor="ps-file"><input ref={file} id="ps-file" type="file" accept="application/pdf" className="block w-full rounded-2xl bg-surface-2 px-4 py-3 text-sm ring-1 ring-line file:mr-3 file:rounded-xl file:border-0 file:bg-primary file:px-3 file:py-1.5 file:font-semibold file:text-white" data-testid="ps-file" /></Field>
      </div>
      {error && <p role="alert" className="text-sm font-semibold text-pink" data-testid="ps-upload-error">{error}</p>}
      <div className="flex justify-end"><Button type="submit" loading={busy} data-testid="ps-upload-send">{!busy && <FileUp className="h-5 w-5" />}{busy ? t("upload.sending") : t("upload.send")}</Button></div>
      {busy && <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />{t("upload.wait")}</p>}
    </form>
  );
}
