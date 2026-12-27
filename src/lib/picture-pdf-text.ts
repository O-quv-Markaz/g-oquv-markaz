/**
 * Text of the pages of a PDF read with pdf.js. No imports on purpose: plain `node` can load this file directly
 * (scripts/check-book.mjs) as well as the server code (picture-pdf.ts).
 */
type Item = { str?: string; transform?: number[]; hasEOL?: boolean };
interface PdfPage { getTextContent(): Promise<{ items: unknown[] }>; cleanup?: () => void }
interface PdfDoc { numPages: number; getPage(n: number): Promise<PdfPage> }

/** Items on (almost) the same height form one line; a bigger jump starts a new one. */
export function pageLines(items: Item[]): string {
  const out: string[] = [];
  let line = "", y: number | null = null;
  for (const it of items) {
    if (typeof it.str !== "string") continue;
    const ty = it.transform?.[5] ?? 0;
    if (y !== null && Math.abs(ty - y) > 3 && line) { out.push(line.trim()); line = ""; }
    y = ty; line += it.str;
    if (it.hasEOL) { out.push(line.trim()); line = ""; y = null; }
  }
  if (line.trim()) out.push(line.trim());
  return out.join("\n");
}

export async function pagesOf(doc: PdfDoc): Promise<string[]> {
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    pages.push(pageLines((await page.getTextContent()).items as Item[]));
    page.cleanup?.();
  }
  return pages;
}
