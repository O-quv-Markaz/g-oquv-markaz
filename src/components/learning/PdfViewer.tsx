"use client";

import { ChevronLeft, ChevronRight, Maximize2, Minimize2, ZoomIn, ZoomOut } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

type PdfDoc = { numPages: number; getPage: (n: number) => Promise<{ getViewport: (o: { scale: number }) => { width: number; height: number }; render: (o: { canvas: HTMLCanvasElement; canvasContext: CanvasRenderingContext2D; viewport: unknown }) => { promise: Promise<void>; cancel: () => void } }> };

/** PDF.js renders one page at a time into a canvas: page navigation, zoom, fullscreen. The bytes come from the authorized, Range-aware file route. */
export default function PdfViewer({ src }: { src: string }) {
  const t = useTranslations("lrn.lib");
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const [error, setError] = useState(false);
  const [full, setFull] = useState(false);

  useEffect(() => {
    let dead = false; let task: { destroy: () => Promise<void> } | null = null; // pdf.js 6: the loading task owns the document (the document itself has no destroy())
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        const lt = pdfjs.getDocument({ url: src, withCredentials: true });
        task = lt;
        const d = (await lt.promise) as unknown as PdfDoc;
        if (dead) { void lt.destroy(); return; }
        setDoc(d);
      } catch { if (!dead) setError(true); }
    })();
    return () => { dead = true; void task?.destroy(); };
  }, [src]);

  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el); setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!doc || !canvas.current || !width) return;
    let task: { cancel: () => void } | null = null; let dead = false;
    (async () => {
      const p = await doc.getPage(page);
      const base = p.getViewport({ scale: 1 });
      const scale = ((width - 2) / base.width) * zoom;
      const vp = p.getViewport({ scale: scale * (window.devicePixelRatio || 1) });
      const c = canvas.current!; const ctx = c.getContext("2d")!;
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      c.style.width = `${Math.floor(vp.width / (window.devicePixelRatio || 1))}px`;
      if (dead) return;
      const r = p.render({ canvas: c, canvasContext: ctx, viewport: vp }); task = r;
      await r.promise.catch(() => undefined);
    })();
    return () => { dead = true; task?.cancel(); };
  }, [doc, page, zoom, width]);

  useEffect(() => { const on = () => setFull(document.fullscreenElement === box.current?.parentElement); document.addEventListener("fullscreenchange", on); return () => document.removeEventListener("fullscreenchange", on); }, []);
  const toggleFull = () => { const root = box.current?.parentElement; if (!root) return; if (document.fullscreenElement) void document.exitFullscreen(); else void root.requestFullscreen?.(); };
  const btn = "grid h-10 w-10 place-items-center rounded-xl bg-surface shadow-soft transition-shadow hover:shadow-lift disabled:opacity-40";
  if (error) return <p className="rounded-2xl bg-pink/10 px-4 py-3 font-semibold text-pink" data-testid="pdf-error">{t("pdfError")}</p>;
  return (
    <div className="flex flex-col bg-bg" data-testid="pdf-viewer">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button type="button" className={btn} disabled={!doc || page <= 1} onClick={() => setPage((p) => p - 1)} aria-label={t("prevPage")} data-testid="pdf-prev"><ChevronLeft className="h-5 w-5" /></button>
        <span className="min-w-28 text-center font-display text-sm font-semibold" data-testid="pdf-page" aria-live="polite">{doc ? t("page", { n: page, total: doc.numPages }) : t("loadingPdf")}</span>
        <button type="button" className={btn} disabled={!doc || page >= doc.numPages} onClick={() => setPage((p) => p + 1)} aria-label={t("nextPage")} data-testid="pdf-next"><ChevronRight className="h-5 w-5" /></button>
        <span className="mx-1 h-6 w-px bg-line" />
        <button type="button" className={btn} disabled={zoom <= 0.5} onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))} aria-label={t("zoomOut")} data-testid="pdf-zoom-out"><ZoomOut className="h-5 w-5" /></button>
        <span className="w-12 text-center text-sm font-semibold" data-testid="pdf-zoom">{Math.round(zoom * 100)}%</span>
        <button type="button" className={btn} disabled={zoom >= 3} onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))} aria-label={t("zoomIn")} data-testid="pdf-zoom-in"><ZoomIn className="h-5 w-5" /></button>
        <button type="button" className={`${btn} ml-auto`} onClick={toggleFull} aria-label={full ? t("exitFullscreen") : t("fullscreen")} data-testid="pdf-full">{full ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}</button>
      </div>
      <div ref={box} className="max-h-[78vh] min-h-64 overflow-auto rounded-2xl bg-surface-2 ring-1 ring-line">
        <canvas ref={canvas} className="mx-auto block" />
      </div>
    </div>
  );
}
