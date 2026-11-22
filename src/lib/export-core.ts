/** Export building blocks (CSV with BOM, column scoping, cell conversion). Pure: used by the streaming routes and the unit tests. */
export type ExportType = "text" | "number" | "money" | "percent" | "date" | "datetime";
export interface ExportCol { key: string; header: string; type?: ExportType; width?: number; personal?: "phone" }
export interface ExportSheet { name: string; columns: ExportCol[]; rows: Record<string, unknown>[] }
export const EXPORT_ROW_LIMIT = 20_000;
export const CSV_BOM = "\uFEFF";

/** Phone and guardian-phone columns exist only for the admin. Teachers' exports never contain phone numbers. */
export function scopeColumns(cols: ExportCol[], opts: { phones: boolean }): ExportCol[] { return cols.filter((c) => !c.personal || (c.personal === "phone" && opts.phones)); }
export const limitRows = <T,>(rows: T[], limit = EXPORT_ROW_LIMIT) => ({ rows: rows.slice(0, limit), truncated: rows.length > limit });

/** CSV escaping: quotes doubled, fields with comma / quote / newline wrapped, and formula injection neutralised (= + - @ at the start of TEXT). */
export function csvCell(v: string): string {
  const safe = /^[=+\-@\t\r]/.test(v) && !/^-?\d+([.,]\d+)?$/.test(v) ? `'${v}` : v;
  return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
const pad = (n: number) => String(n).padStart(2, "0");
/** Value as it appears in a CSV (dates ISO, numbers with a dot, times in Tashkent). */
export function cellText(v: unknown, type: ExportType = "text"): string {
  if (v === null || v === undefined || v === "") return "";
  if (v instanceof Date) { if (type === "date") { const s = new Date(v.getTime() + 5 * 3600_000); return `${s.getUTCFullYear()}-${pad(s.getUTCMonth() + 1)}-${pad(s.getUTCDate())}`; } const s = new Date(v.getTime() + 5 * 3600_000); return `${s.getUTCFullYear()}-${pad(s.getUTCMonth() + 1)}-${pad(s.getUTCDate())} ${pad(s.getUTCHours())}:${pad(s.getUTCMinutes())}`; }
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  return String(v);
}
export function csvLine(cells: string[]): string { return cells.map(csvCell).join(",") + "\r\n"; }
/** A whole workbook as CSV: one block per sheet (title row, header, rows), blocks separated by a blank line. Starts with a BOM so Excel reads UTF-8. */
export function buildCsv(sheets: ExportSheet[]): string {
  let out = CSV_BOM;
  sheets.forEach((s, i) => {
    if (i > 0) out += "\r\n";
    if (sheets.length > 1) out += csvLine([s.name]);
    out += csvLine(s.columns.map((c) => c.header));
    for (const r of s.rows) out += csvLine(s.columns.map((c) => cellText(r[c.key], c.type)));
  });
  return out;
}
/** Excel sheet names: max 31 characters, none of [ ] : * ? / \, unique. */
export function sheetName(name: string, used: Set<string>): string {
  const base = (name.replace(/[\[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim() || "Sheet").slice(0, 31);
  let n = base, i = 2;
  while (used.has(n.toLowerCase())) { const suffix = ` ${i++}`; n = base.slice(0, 31 - suffix.length) + suffix; }
  used.add(n.toLowerCase());
  return n;
}
/** "YYYY-MM-DD" or "YYYY-MM" strings become real dates for Excel. */
export function toDate(v: unknown): Date | null {
  if (v instanceof Date) return v;
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(`${v}T00:00:00Z`);
  if (typeof v === "string" && /^\d{4}-\d{2}$/.test(v)) return new Date(`${v}-01T00:00:00Z`);
  return null;
}
export const NUM_FMT: Record<ExportType, string | undefined> = { text: undefined, number: "#,##0.##", money: "#,##0", percent: "0.0", date: "yyyy-mm-dd", datetime: "yyyy-mm-dd hh:mm" };
export const contentDisposition = (filename: string) => `attachment; filename="${filename.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
export const safeFilename = (s: string) => s.replace(/[^\p{L}\p{N}._-]+/gu, "_").replace(/_+/g, "_").slice(0, 80);
