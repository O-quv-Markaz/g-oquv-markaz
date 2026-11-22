"use client";

import { Loader2, UploadCloud, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { useErrorText } from "@/components/forms/fields";
import { uploadFile, type UploadResult } from "@/lib/upload-client";
import { cn } from "@/lib/utils";

/** Drag-and-drop / click upload with a real progress bar and a cancel button (the file is streamed by the server). */
export function UploadDrop({ purpose, accept, onDone, label, hint, compact, testId = "upload-drop", disabled }: {
  purpose: "file" | "cover" | "image"; accept: string; onDone: (r: UploadResult) => void; label?: string; hint?: string; compact?: boolean; testId?: string; disabled?: boolean;
}) {
  const t = useTranslations("lrn.mat.form");
  const err = useErrorText();
  const input = useRef<HTMLInputElement>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start(file: File | undefined) {
    if (!file || pct !== null) return;
    setError(null); setPct(0);
    const u = uploadFile(file, purpose, setPct);
    cancelRef.current = u.cancel;
    const r = await u.promise;
    cancelRef.current = null; setPct(null);
    if (r.ok) onDone(r); else if (r.code !== "cancelled") setError(err(r.code) ?? t("none"));
  }
  return (
    <div>
      <div
        role="button" tabIndex={0} aria-disabled={disabled} data-testid={testId}
        onClick={() => !disabled && pct === null && input.current?.click()}
        onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !disabled && pct === null) { e.preventDefault(); input.current?.click(); } }}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) void start(e.dataTransfer.files[0]); }}
        className={cn("flex cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed px-4 text-center transition-colors", compact ? "py-4" : "py-7", over ? "border-primary bg-primary/10" : "border-line bg-surface-2 hover:border-primary/60", disabled && "cursor-not-allowed opacity-60")}
      >
        {pct === null ? (
          <><UploadCloud className="h-7 w-7 text-primary" aria-hidden /><p className="font-display font-semibold">{label ?? t("drop")}</p>{!compact && <p className="text-sm text-muted">{hint ?? t("dropHint")}</p>}</>
        ) : (
          <div className="w-full max-w-sm" data-testid="upload-progress">
            <p className="flex items-center justify-center gap-2 font-display font-semibold"><Loader2 className="h-4 w-4 animate-spin" />{t("uploading", { n: pct })}</p>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-line/70" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-gradient-to-r from-primary to-mint transition-[width]" style={{ width: `${pct}%` }} /></div>
            <button type="button" onClick={(e) => { e.stopPropagation(); cancelRef.current?.(); }} className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-pink"><X className="h-4 w-4" />{t("cancel")}</button>
          </div>
        )}
      </div>
      <input ref={input} type="file" hidden accept={accept} data-testid={`${testId}-input`} onChange={(e) => { void start(e.target.files?.[0]); e.target.value = ""; }} />
      {error && <p role="alert" data-testid="upload-error" className="mt-2 text-sm font-semibold text-pink">{error}</p>}
    </div>
  );
}
