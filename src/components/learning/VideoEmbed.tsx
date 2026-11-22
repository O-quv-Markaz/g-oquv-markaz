import { toEmbedUrl } from "@/lib/learn-core";

/** Only YouTube (youtube-nocookie) and Vimeo are ever put in an iframe: the URL is re-checked here, whatever the database holds. */
export function VideoEmbed({ url, title }: { url: string; title: string }) {
  const e = toEmbedUrl(url);
  if (!e) return null;
  return (
    <div className="aspect-video w-full overflow-hidden rounded-3xl bg-deep shadow-soft" data-testid="video-embed">
      <iframe src={e.url} title={title} loading="lazy" className="h-full w-full" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation" />
    </div>
  );
}
