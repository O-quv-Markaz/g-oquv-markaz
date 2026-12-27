"use client";

import { FileText, Loader2, Paperclip, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { formatBytes } from "@/lib/homework-core";
import { ACCEPT, uploadFile } from "@/lib/upload-client";

export interface ExistingFile { id: string; name: string; size: number }
export interface UploadedFile { key: string; name: string; size: number }
interface Pending { id: number; name: string; pct: number; cancel: () => void }
let nextId = 1;

/**
 * Files of a task (teacher) or of a submission (student): the files already saved can be kept or removed, new ones are uploaded at once with
 * a progress bar and become "candidates" that the server re-checks when the form is saved. Controlled by the parent form.
 */
export function FilePicker({ scope, existing, keep, onKeep, files, onFiles, max, disabled, onBusy }: {
  scope: "assignment" | "submission"; existing: ExistingFile[]; keep: string[]; onKeep: (ids: string[]) => void;
  files: UploadedFile[]; onFiles: (f: UploadedFile[]) => void; max: number; disabled?: boolean; onBusy?: (busy: boolean) => void;
}) {
  const t = useTranslations("hw.files");
  const tu = useTranslations("hw.upErr");
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const total = keep.length + files.length + pending.length;

  async function pick(list: FileList | null) {
    if (!list) return;
    const room = Math.max(0, max - total);
    const chosen = [...list].slice(0, room);
    if (list.length > room) toast.error(t("max", { n: max }));
    for (const f of chosen) {
      const id = nextId++;
      const up = uploadFile(f, "file", (pct) => setPending((p) => p.map((x) => (x.id === id ? { ...x, pct } : x))), `/api/homework/upload?scope=${scope}`);
      setPending((p) => { const next = [...p, { id, name: f.name, pct: 0, cancel: up.cancel }]; onBusy?.(true); return next; });
      void up.promise.then((r) => {
        setPending((p) => { const next = p.filter((x) => x.id !== id); if (!next.length) onBusy?.(false); return next; });
        if (r.ok) onFiles([...filesRef.current, { key: r.key, name: f.name, size: r.size }]);
        else if (r.code !== "cancelled") toast.error(`${f.name}: ${tu(r.code as never)}`);
      });
    }
    if (input.current) input.current.value = "";
  }
  // the newest list inside the async callbacks above
  const filesRef = useRef(files);
  filesRef.current = files;

  return (
    <div className="space-y-2">
      {existing.length > 0 && (
        <ul className="space-y-2">
          {existing.map((f) => (
            <li key={f.id} className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3 ring-1 ring-line">
              <FileText className="h-5 w-5 shrink-0 text-primary" aria-hidden />
              <span className={`min-w-0 flex-1 truncate font-semibold ${keep.includes(f.id) ? "" : "text-muted line-through"}`}>{f.name}</span>
              <span className="shrink-0 text-xs text-muted">{formatBytes(f.size)}</span>
              {keep.includes(f.id)
                ? <button type="button" disabled={disabled} onClick={() => onKeep(keep.filter((k) => k !== f.id))} aria-label={`${t("cancel")}: ${f.name}`} title={t("cancel")} className="grid h-9 w-9 place-items-center rounded-xl text-pink hover:bg-pink/10"><X className="h-4 w-4" /></button>
                : <button type="button" disabled={disabled} onClick={() => onKeep([...keep, f.id])} className="rounded-xl px-2 py-1 text-xs font-bold text-primary hover:bg-primary/10">↺</button>}
            </li>
          ))}
        </ul>
      )}
      {files.length > 0 && (
        <ul className="space-y-2">
          {files.map((f) => (
            <li key={f.key} className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3 ring-1 ring-mint/40" data-testid="hw-uploaded">
              <FileText className="h-5 w-5 shrink-0 text-mint" aria-hidden />
              <span className="min-w-0 flex-1 truncate font-semibold">{f.name}</span>
              <span className="shrink-0 text-xs text-muted">{formatBytes(f.size)}</span>
              <button type="button" disabled={disabled} onClick={() => onFiles(files.filter((x) => x.key !== f.key))} aria-label={`${t("cancel")}: ${f.name}`} title={t("cancel")} className="grid h-9 w-9 place-items-center rounded-xl text-pink hover:bg-pink/10"><X className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}
      {pending.map((p) => (
        <div key={p.id} className="rounded-2xl bg-surface-2 p-3 ring-1 ring-line">
          <div className="flex items-center gap-3"><Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" /><span className="min-w-0 flex-1 truncate text-sm font-semibold">{p.name}</span><span className="text-xs text-muted">{t("uploading", { pct: p.pct })}</span><button type="button" onClick={p.cancel} aria-label={t("cancel")} className="grid h-8 w-8 place-items-center rounded-xl text-pink hover:bg-pink/10"><X className="h-4 w-4" /></button></div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${p.pct}%` }} /></div>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={disabled || total >= max} onClick={() => input.current?.click()} className="inline-flex min-h-11 items-center gap-2 rounded-2xl px-4 py-2 font-display text-sm font-semibold text-primary ring-1 ring-primary/40 hover:bg-primary/10 disabled:opacity-50" data-testid="hw-add-file">
          <Paperclip className="h-4 w-4" />{t("add")}
        </button>
        <span className="text-xs text-muted">{t("max", { n: max })}</span>
      </div>
      <input ref={input} type="file" multiple accept={ACCEPT.file} className="sr-only" onChange={(e) => void pick(e.target.files)} data-testid="hw-file-input" tabIndex={-1} aria-label={t("add")} />
      <p className="text-xs text-muted">{t("hint")}</p>
    </div>
  );
}
