"use client";

import { Download, FileText, Paperclip } from "lucide-react";
import { useTranslations } from "next-intl";
import { formatBytes } from "@/lib/homework-core";
import { cn } from "@/lib/utils";

const tone: Record<string, string> = {
  TODO: "bg-primary/15 text-primary", OVERDUE: "bg-pink/20 text-[#b3205c] dark:text-pink", SUBMITTED: "bg-sun/30 text-[#8a6100] dark:text-sun",
  LATE: "bg-coral/20 text-[#b24a22] dark:text-coral", GRADED: "bg-mint/20 text-[#058a68] dark:text-mint", RETURNED: "bg-pink/20 text-[#b3205c] dark:text-pink", MISSED: "bg-line text-muted",
  DRAFT: "bg-sun/30 text-[#8a6100] dark:text-sun", PUBLISHED: "bg-mint/20 text-[#058a68] dark:text-mint", CLOSED: "bg-line text-muted",
  TO_REVIEW: "bg-sun/30 text-[#8a6100] dark:text-sun", MISSING: "bg-pink/15 text-[#b3205c] dark:text-pink",
};

/** One badge for every kind of homework state: kind "status" (student), "astatus" (assignment) or "queue" (teacher's list). */
export function HwBadge({ kind, value, className }: { kind: "status" | "astatus" | "queue"; value: string; className?: string }) {
  const t = useTranslations("hw");
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold", tone[value] ?? tone.CLOSED, className)}>{t(`${kind}.${value}` as never)}</span>;
}

export interface FileRef { id: string; name: string; size: number; kind: string; href: string }
/** The files of a task or a submission as tappable rows (open in a new tab; office files download). */
export function FileList({ files, empty }: { files: FileRef[]; empty?: string }) {
  const t = useTranslations("hw.files");
  if (!files.length) return empty ? <p className="text-sm text-muted">{empty}</p> : null;
  return (
    <ul className="space-y-2">
      {files.map((f) => (
        <li key={f.id} className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3 ring-1 ring-line">
          <FileText className="h-5 w-5 shrink-0 text-primary" aria-hidden />
          <a href={f.href} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate font-semibold hover:text-primary" data-testid="hw-file">{f.name}</a>
          <span className="shrink-0 text-xs text-muted">{formatBytes(f.size)}</span>
          <a href={`${f.href}?download=1`} aria-label={t("download")} title={t("download")} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-primary hover:bg-primary/10"><Download className="h-4 w-4" /></a>
        </li>
      ))}
    </ul>
  );
}
export { Paperclip };
