import JSZip from "jszip";

/**
 * Makes a big .docx small BEFORE it is sent to the server (runs in the browser; the same code is tried in Node by the tests).
 * The book text, the tables and the bold marks live in word/document.xml; the pictures, embedded objects and fonts only make the file big.
 * So everything under word/media/, word/embeddings/ and word/fonts/ is taken out, the relationships that pointed to them are dropped,
 * and the package is packed again. word/document.xml is copied as it is: text, tables and bold runs do not change.
 */
export const DOCX_PICK_MAX_BYTES = 150 * 1024 * 1024; // the original file the admin may pick
export const DOCX_SEND_MAX_BYTES = 10 * 1024 * 1024; // what the server takes (the cleaned file)
export const STRIP_PREFIXES = ["word/media/", "word/embeddings/", "word/fonts/"] as const;

export type StripErrorCode = "tooBigPick" | "notDocx" | "stillTooLarge" | "failed";
export interface StripResult { before: number; after: number; removed: number; bytes: Uint8Array }

const REL_FILES = /^word\/(?:_rels\/[^/]+\.rels|[^/]+\/_rels\/[^/]+\.rels)$/;
const removedTarget = (target: string) => {
  const t = target.replace(/^\/?(?:word\/)?/, "").replace(/^\.\//, "");
  return STRIP_PREFIXES.some((p) => t.startsWith(p.replace(/^word\//, "")));
};

/** Drops the `<Relationship>` lines of the .rels files that point into a removed folder (a dangling link would make Word complain). */
function cleanRels(xml: string): string {
  return xml.replace(/<Relationship\b[^>]*?\/>/g, (rel) => {
    const m = /\bTarget\s*=\s*"([^"]*)"/.exec(rel);
    return m && removedTarget(m[1]!) ? "" : rel;
  });
}

export class StripError extends Error {
  constructor(readonly code: StripErrorCode) { super(code); }
}

export async function stripDocx(data: ArrayBuffer | Uint8Array, opts: { sendMax?: number; pickMax?: number } = {}): Promise<StripResult> {
  const before = data.byteLength;
  if (before > (opts.pickMax ?? DOCX_PICK_MAX_BYTES)) throw new StripError("tooBigPick");
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(data); } catch { throw new StripError("notDocx"); }
  if (!zip.file("word/document.xml")) throw new StripError("notDocx");
  try {
    const doomed = Object.keys(zip.files).filter((n) => STRIP_PREFIXES.some((p) => n.startsWith(p)));
    for (const n of doomed) zip.remove(n); // the entries are never unpacked, so a 60 MB picture costs no memory
    for (const n of Object.keys(zip.files).filter((x) => REL_FILES.test(x))) {
      const f = zip.file(n); if (!f) continue;
      const xml = await f.async("string"), clean = cleanRels(xml);
      if (clean !== xml) zip.file(n, clean);
    }
    const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 9 } });
    if (bytes.byteLength > (opts.sendMax ?? DOCX_SEND_MAX_BYTES)) throw new StripError("stillTooLarge");
    return { before, after: bytes.byteLength, removed: doomed.filter((n) => !n.endsWith("/")).length, bytes };
  } catch (e) {
    if (e instanceof StripError) throw e;
    throw new StripError("failed"); // e.g. the browser ran out of memory while packing
  }
}

/** "62 MB", "340 KB": for the message "62 MB -> 340 KB". */
export function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1).replace(/\.0$/, "")} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}
