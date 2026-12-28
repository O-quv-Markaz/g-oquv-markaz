"use client";

import type { OpenPdf } from "./picture-ocr-client";
import { renderPageJpeg } from "./picture-ocr-client";

/**
 * Scanned book, browser side, the default way: pdf.js makes the page picture, Tesseract (English) reads it here in the browser.
 * Only the text goes to the server. The first time Tesseract downloads its engine and the English language file (a few MB); the browser keeps them afterwards.
 */
export type ScanProgress =
  | { kind: "loading"; percent: number } // the engine / language file is being loaded
  | { kind: "page"; page: number; index: number; total: number; percent: number }; // page `index` of `total` is being read

type Worker = import("tesseract.js").Worker;
let shared: Promise<Worker> | null = null;
let onProgress: ((p: { status: string; progress: number }) => void) | null = null;

/** One Tesseract worker for the whole session (loading it again for every page would download and compile it again). */
function getWorker(): Promise<Worker> {
  if (!shared) {
    shared = import("tesseract.js").then(({ createWorker }) => createWorker("eng", 1, { logger: (m) => onProgress?.(m) })).catch((e) => { shared = null; throw e; });
  }
  return shared;
}

export async function stopScanWorker() {
  const w = shared; shared = null;
  if (w) await (await w).terminate().catch(() => undefined);
}

/** Reads the pages `from..to` of an opened PDF; returns the raw text of every page, in order. */
export async function readPagesWithTesseract(doc: OpenPdf, from: number, to: number, progress: (p: ScanProgress) => void): Promise<string[]> {
  onProgress = (m) => {
    if (/loading|initializ/i.test(m.status)) progress({ kind: "loading", percent: Math.round(m.progress * 100) });
  };
  const worker = await getWorker();
  const total = to - from + 1, out: string[] = [];
  for (let n = from; n <= to; n++) {
    const index = n - from + 1;
    progress({ kind: "page", page: n, index, total, percent: 0 });
    onProgress = (m) => { if (m.status === "recognizing text") progress({ kind: "page", page: n, index, total, percent: Math.round(m.progress * 100) }); };
    const picture = await renderPageJpeg(doc, n);
    const { data } = await worker.recognize(picture);
    out.push(data.text ?? "");
  }
  onProgress = null;
  return out;
}

/** Page texts as one text; a line marks where each page begins (the admin sees which page a mistake came from). */
export const PAGE_MARK = (n: number) => `--- page ${n} ---`;
export function joinPages(from: number, texts: string[]): string {
  return texts.map((t, i) => `${PAGE_MARK(from + i)}\n${t.trim()}`).join("\n\n");
}
