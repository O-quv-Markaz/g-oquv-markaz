"use client";

import { Paperclip } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";
import { ClayIcon, type ClayKind } from "@/components/ui/ClayIcon";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { Link } from "@/i18n/navigation";
import { emitXp } from "@/lib/xp-client";
import { isEmptyTextBlock, type Block } from "@/lib/learn-core";
import { mediaUrl } from "@/lib/upload-client";
import { cn } from "@/lib/utils";
import { AudioPlayer } from "./AudioPlayer";
import { MarkdownView } from "./MarkdownView";
import { VideoEmbed } from "./VideoEmbed";

const ICON: Record<string, ClayKind> = { PDF: "reading", DOCUMENT: "writing", AUDIO: "listening", IMAGE: "speaking", VIDEO_LINK: "speaking", LINK: "trophy" };

/** Cover image from our storage, or a generated 3D clay icon for the material type. */
export function MaterialCover({ type, coverPath, size = 72, className }: { type: string; coverPath: string | null; size?: number; className?: string }) {
  const url = mediaUrl(coverPath);
  // eslint-disable-next-line @next/next/no-img-element
  if (url) return <img src={url} alt="" loading="lazy" className={cn("h-full w-full object-cover", className)} />;
  return <div className={cn("grid h-full w-full place-items-center bg-gradient-to-br from-primary/15 via-mint/15 to-sun/25", className)}><ClayIcon kind={ICON[type] ?? "reading"} size={size} /></div>;
}

export const formatSize = (t: (k: "size.kb" | "size.mb", v: { n: string }) => string, bytes: number) =>
  bytes >= 1024 * 1024 ? t("size.mb", { n: (bytes / 1024 / 1024).toFixed(1) }) : t("size.kb", { n: String(Math.max(1, Math.round(bytes / 1024))) });

export interface LessonMaterialInfo { id: string; title: string; type: string; sizeBytes: number; allowDownload: boolean }
export interface VocabRow { word: string; translationUz: string; translationRu: string; example: string }

/** The blocks of a lesson as a student sees them (also used for the teacher's "preview as student"). */
export function LessonBlocksView({ blocks, vocabulary, materials, links = true }: { blocks: Block[]; vocabulary: VocabRow[]; materials: Record<string, LessonMaterialInfo>; links?: boolean }) {
  const tl = useTranslations("lrn.learn");
  const tt = useTranslations("lrn.type");
  let hidden = false;
  const shown = blocks.filter((b) => !isEmptyTextBlock(b)); // empty text / key-points blocks are never shown to students
  const parts = shown.map((b) => {
    if (b.type === "text") return <MarkdownView key={b.id}>{b.markdown}</MarkdownView>;
    if (b.type === "callout") return (
      <aside key={b.id} className="rounded-3xl bg-sun/20 p-5 ring-1 ring-sun/50" data-testid="callout"><p className="mb-1 font-display text-sm font-bold uppercase tracking-wide text-[#8a6100] dark:text-sun">{tl("keyPoints")}</p><MarkdownView>{b.markdown}</MarkdownView></aside>
    );
    if (b.type === "video") return <VideoEmbed key={b.id} url={b.url} title={tl("title")} />;
    if (b.type === "audio") {
      const m = materials[b.materialId];
      if (!m) { hidden = true; return null; }
      return <AudioPlayer key={b.id} src={`/api/materials/${m.id}/file`} title={m.title} />;
    }
    if (b.type === "attachments") {
      const list = b.materialIds.map((i) => materials[i]).filter(Boolean) as LessonMaterialInfo[];
      if (list.length < b.materialIds.length) hidden = true;
      if (!list.length) return null;
      return (
        <section key={b.id} data-testid="attachments"><h3 className="mb-2 flex items-center gap-2 text-lg font-semibold"><Paperclip className="h-5 w-5 text-primary" />{tl("files")}</h3>
          <ul className="grid gap-2 sm:grid-cols-2">{list.map((m) => {
            const body = <><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary"><Paperclip className="h-5 w-5" /></span><span className="min-w-0"><span className="block truncate font-display font-semibold">{m.title}</span><span className="text-sm text-muted">{tt(m.type as never)}</span></span></>;
            return <li key={m.id}>{links ? <Link href={`/library/${m.id}`} className="card flex items-center gap-3 p-3 transition-shadow hover:shadow-lift">{body}</Link> : <div className="card flex items-center gap-3 p-3">{body}</div>}</li>;
          })}</ul></section>
      );
    }
    return <VocabTable key={b.id} rows={vocabulary} />;
  });
  return (
    <div className="space-y-6" data-testid="lesson-blocks">
      {parts}
      {hidden && <p className="text-sm text-muted">{tl("fileHidden")}</p>}
      {shown.length === 0 && <p className="text-muted">{tl("lessonEmpty")}</p>}
    </div>
  );
}

export function VocabTable({ rows }: { rows: VocabRow[] }) {
  const tl = useTranslations("lrn.learn");
  const ts = useTranslations("lrn.soon");
  const locale = useLocale();
  if (!rows.length) return null;
  return (
    <section data-testid="vocab" className="card p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-semibold">{tl("vocab")}</h3>
        <span aria-disabled className="flex items-center gap-2 rounded-2xl bg-surface-2 px-3 py-1.5 font-display text-sm font-semibold opacity-80 ring-1 ring-line">{ts("practice")}<ComingSoon /></span></div>
      <ul className="divide-y divide-line/70">
        {rows.map((r, i) => (
          <li key={i} className="grid gap-x-4 gap-y-0.5 py-2.5 sm:grid-cols-[1fr_1fr_1fr]" data-testid="vocab-row">
            <div><p className="font-display text-lg font-bold">{r.word}</p>{r.example && <p className="text-sm italic text-muted">{r.example}</p>}</div>
            <p className={cn("font-semibold", locale === "ru" && "order-2 sm:order-none")}><span className="mr-1 text-xs font-bold uppercase text-muted sm:hidden">UZ</span>{r.translationUz || "—"}</p>
            <p className="font-semibold"><span className="mr-1 text-xs font-bold uppercase text-muted sm:hidden">RU</span>{r.translationRu || "—"}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Heartbeat: while the page is open, the tab is visible and the student has been active in the last minute, tell the server every 30 s. */
export function StudyTracker({ kind, id }: { kind: "lesson" | "material"; id: string }) {
  useEffect(() => {
    let last = Date.now();
    const touch = () => { last = Date.now(); };
    const evs = ["pointermove", "keydown", "scroll", "touchstart", "click"] as const;
    evs.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible" || Date.now() - last > 60_000) return; // hidden tab or idle student: nothing counts
      void fetch("/api/learning/heartbeat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, id, seconds: 30, visible: true }), keepalive: true })
        .then((r) => r.json()).then((j: { xp?: { awarded: number; level: number; leveledUp: boolean } | null }) => emitXp(j.xp)).catch(() => undefined); // daily goal reached: +10 XP chip
    }, 30_000);
    return () => { window.clearInterval(timer); evs.forEach((e) => window.removeEventListener(e, touch)); };
  }, [kind, id]);
  return null;
}
