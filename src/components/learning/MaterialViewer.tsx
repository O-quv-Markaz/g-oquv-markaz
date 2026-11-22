"use client";

import { Download, ExternalLink, Lock } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { toEmbedUrl, toSafeLink } from "@/lib/learn-core";
import { formatDay } from "@/lib/weekday";
import { AudioPlayer } from "./AudioPlayer";
import { PdfViewer } from "./PdfViewerLazy";
import { VideoEmbed } from "./VideoEmbed";

export interface ViewerMaterial { id: string; title: string; description: string; type: string; url: string | null; allowDownload: boolean; sizeBytes: number; createdAt: string }

/** The material page body: PDF viewer, audio player, image, video embed, link card or a download card for documents. Download only when allowed. */
export function MaterialViewer({ m, isStudent }: { m: ViewerMaterial; isStudent: boolean }) {
  const t = useTranslations("lrn.lib");
  const locale = useLocale();
  const file = `/api/materials/${m.id}/file`;
  const canDownload = (m.allowDownload || !isStudent) && ["PDF", "DOCUMENT", "AUDIO", "IMAGE"].includes(m.type);
  const link = m.type === "LINK" ? toSafeLink(m.url ?? "") : null;
  return (
    <div className="space-y-4" data-testid="material-viewer">
      {m.type === "PDF" && <PdfViewer src={file} />}
      {m.type === "AUDIO" && <AudioPlayer src={file} title={m.title} />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {m.type === "IMAGE" && <img src={file} alt={m.title} className="mx-auto max-h-[75vh] max-w-full rounded-3xl shadow-soft" data-testid="material-image" />}
      {m.type === "VIDEO_LINK" && toEmbedUrl(m.url ?? "") && <VideoEmbed url={m.url ?? ""} title={m.title} />}
      {m.type === "LINK" && link && (
        <div className="card flex flex-wrap items-center justify-between gap-3 p-5"><div className="min-w-0"><p className="break-all font-display font-semibold">{new URL(link).hostname}</p><p className="text-sm text-muted">{t("linkNote")}</p></div>
          <a href={link} target="_blank" rel="noopener noreferrer" data-testid="open-link"><Button type="button"><ExternalLink className="h-5 w-5" />{t("openLink")}</Button></a></div>
      )}
      {m.type === "DOCUMENT" && <p className="rounded-2xl bg-surface-2 px-4 py-3 text-muted ring-1 ring-line">{t("preview")}</p>}
      <div className="flex flex-wrap items-center gap-3">
        {canDownload && <a href={`${file}?download=1`} download data-testid="download-btn"><Button type="button" variant="sun"><Download className="h-5 w-5" />{t("download")}</Button></a>}
        {!canDownload && ["PDF", "AUDIO", "IMAGE"].includes(m.type) && <p className="flex items-center gap-2 text-sm font-semibold text-muted" data-testid="view-only"><Lock className="h-4 w-4" />{t("viewOnly")}</p>}
        <span className="text-sm text-muted">{t("added", { date: formatDay(locale, m.createdAt) })}</span>
      </div>
    </div>
  );
}
