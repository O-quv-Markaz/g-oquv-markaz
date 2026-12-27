import "server-only";
import { looksScanned } from "./picture-core";
import { pagesOf } from "./picture-pdf-text";

export type PdfResult = { ok: true; pages: string[] } | { ok: false; code: "badPdf" | "scanned" | "tooManyPages" };
export const MAX_PAGES = 1500;

/**
 * The text of every page of a PDF (lines rebuilt from the text positions). Nothing is rendered and nothing is run:
 * no fonts, no scripts. A PDF without a text layer (a scan) is reported as `scanned`, never silently as empty.
 */
export async function extractPdfPages(data: Uint8Array): Promise<PdfResult> {
  if (data.length < 8 || Buffer.from(data.subarray(0, 5)).toString("latin1") !== "%PDF-") return { ok: false, code: "badPdf" };
  // pdf.js is loaded by node itself at run time (not bundled): the browser PDF viewer bundles its own copy
  const pdfjs = await import(/* webpackIgnore: true */ "pdfjs-dist/legacy/build/pdf.mjs");
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(data), useSystemFonts: false, disableFontFace: true, verbosity: 0 }).promise;
  } catch { return { ok: false, code: "badPdf" }; }
  try {
    if (doc.numPages > MAX_PAGES) return { ok: false, code: "tooManyPages" };
    const pages = await pagesOf(doc);
    return looksScanned(pages) ? { ok: false, code: "scanned" } : { ok: true, pages };
  } catch { return { ok: false, code: "badPdf" }; }
  finally { await (doc as { cleanup?: () => Promise<void> }).cleanup?.().catch(() => undefined); }
}
