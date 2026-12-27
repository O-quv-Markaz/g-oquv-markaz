"use client";

/**
 * Scanned book, browser side: pdf.js opens the PDF the admin picked ON THIS COMPUTER and turns the chosen pages into JPEG pictures
 * (about 1600 px wide). Only those pictures are sent to the server; the PDF itself never leaves the browser.
 */
export const OCR_WIDTH = 1600;
export const OCR_JPEG_QUALITY = 0.85;

type PdfPage = { getViewport: (o: { scale: number }) => { width: number; height: number }; render: (o: { canvas: HTMLCanvasElement; canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }) => { promise: Promise<unknown> }; cleanup?: () => void };
export interface OpenPdf { numPages: number; getPage: (n: number) => Promise<PdfPage>; destroy: () => Promise<void> | void }

export async function openPdf(file: File): Promise<OpenPdf> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = (await task.promise) as unknown as Omit<OpenPdf, "destroy">;
  return { numPages: doc.numPages, getPage: (n) => doc.getPage(n), destroy: () => task.destroy() }; // the loading task owns the document and its worker
}

/** One page as a JPEG, `width` px wide (white background, so a transparent page is not black). */
export async function renderPageJpeg(doc: OpenPdf, pageNumber: number, width = OCR_WIDTH): Promise<Blob> {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: width / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", OCR_JPEG_QUALITY));
  page.cleanup?.();
  canvas.width = canvas.height = 0; // free the memory at once
  if (!blob) throw new Error("no picture");
  return blob;
}
