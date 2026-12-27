import "server-only";
import ExcelJS from "exceljs";
import { COLS, IMPORT_LIMITS, SAMPLE_MARK, cellText, mapHeaders, parseCsv, sniff, type Cells, type Col, type HeaderMap, type RawRow } from "./import-core";

export type ReadError = "tooBig" | "empty" | "badType" | "badFile" | "noHeader" | "missingColumns" | "tooManyRows";
export interface ReadOk { ok: true; kind: "xlsx" | "csv"; headers: HeaderMap; headerRow: string[]; rows: RawRow[]; samples: number; sheetName: string }
export type ReadResult = ReadOk | { ok: false; code: ReadError; missing?: Col[] };

/** One worksheet cell as a plain value (Date, number, string). Formulas give their stored result and are NEVER evaluated. */
function plain(v: ExcelJS.CellValue): unknown {
  if (v === null || v === undefined) return "";
  if (v instanceof Date || typeof v === "number" || typeof v === "string" || typeof v === "boolean") return v;
  if (typeof v === "object") {
    const o = v as unknown as Record<string, unknown>;
    if ("result" in o) return o.result instanceof Date || typeof o.result === "number" ? o.result : cellText(o.result);
    return cellText(v);
  }
  return "";
}

/** Reads an uploaded .xlsx or .csv. The content decides (zip signature / plain UTF-8 text), the extension must only agree with it. */
export async function readImportFile(name: string, bytes: Uint8Array): Promise<ReadResult> {
  if (bytes.length === 0) return { ok: false, code: "empty" };
  if (bytes.length > IMPORT_LIMITS.bytes) return { ok: false, code: "tooBig" };
  const ext = name.toLowerCase().match(/\.(xlsx|csv)$/)?.[1];
  const kind = sniff(bytes);
  if (!ext || kind === "other" || kind !== ext) return { ok: false, code: "badType" };

  let table: unknown[][] = [];
  let sheetName = "";
  if (kind === "csv") table = parseCsv(new TextDecoder("utf-8").decode(bytes));
  else {
    try {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(Buffer.from(bytes) as never);
      const ws = wb.worksheets.find((w) => w.state === "visible" && w.rowCount > 0) ?? wb.worksheets[0];
      if (!ws) return { ok: false, code: "empty" };
      if (ws.actualRowCount > IMPORT_LIMITS.rows + 50) return { ok: false, code: "tooManyRows" };
      sheetName = ws.name;
      const width = Math.min(ws.columnCount, 40);
      const collected: unknown[][] = [];
      ws.eachRow({ includeEmpty: true }, (row, n) => {
        const cells: unknown[] = [];
        for (let c = 1; c <= width; c++) cells.push(plain(row.getCell(c).value));
        collected[n - 1] = cells;
      });
      table = Array.from(collected, (r) => r ?? []);
    } catch {
      return { ok: false, code: "badFile" };
    }
  }

  const hi = table.findIndex((r) => r.some((c) => cellText(c)));
  if (hi < 0) return { ok: false, code: "empty" };
  const headerRow = table[hi]!.map((c) => cellText(c));
  const headers = mapHeaders(headerRow);
  if (headers.missing.length) return { ok: false, code: "missingColumns", missing: headers.missing };
  const rows: RawRow[] = [];
  let samples = 0;
  for (let i = hi + 1; i < table.length; i++) {
    const line = table[i] ?? [];
    if (!line.some((c) => cellText(c))) continue; // blank rows are not counted
    const cells: Cells = {};
    for (const c of COLS) { const ix = headers.index[c]; if (ix !== undefined) cells[c] = line[ix]; }
    if (cellText(cells.note).startsWith(SAMPLE_MARK)) { samples++; continue; }
    rows.push({ rowNo: i + 1, cells });
    if (rows.length > IMPORT_LIMITS.rows) return { ok: false, code: "tooManyRows" };
  }
  if (!rows.length) return { ok: false, code: "empty" }; // a file with only the template examples has nothing to import
  return { ok: true, kind, headers, headerRow, rows, samples, sheetName };
}

// ------------------------------------------------------------------------------------------------ writers
type L = (key: string, values?: Record<string, string | number>) => string;
const HEAD_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0E8CB5" } };
const style = (ws: ExcelJS.Worksheet, widths: number[]) => {
  const h = ws.getRow(1);
  h.font = { bold: true, color: { argb: "FFFFFFFF" } }; h.alignment = { vertical: "middle", wrapText: true }; h.height = 30;
  h.eachCell((c) => { c.fill = HEAD_FILL; });
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.views = [{ state: "frozen", ySplit: 1 }];
};
const toBuffer = async (wb: ExcelJS.Workbook) => Buffer.from(await wb.xlsx.writeBuffer());
const REQUIRED = ["firstName", "lastName", "phone"];

/** The downloadable template: Uzbek headers, a note on every header, example rows, a sheet of explanations and the list of groups to choose from. */
export async function buildTemplate(l: L, groups: string[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(l("sheet"));
  ws.addRow(COLS.map((c) => l(`col.${c}`) + (REQUIRED.includes(c) ? "*" : "")));
  style(ws, [18, 18, 18, 16, 10, 24, 22, 18, 16, 16, 34]);
  COLS.forEach((c, i) => { ws.getRow(1).getCell(i + 1).note = l(`hint.${c}`); });
  const g = groups[0] ?? "";
  const g2 = groups[1] ?? g;
  const mark = `${SAMPLE_MARK}: ${l("sample.delete")}`;
  const samples = [
    ["Aziza", "Karimova", "+998 90 123 45 67", "14.05.2012", l("sample.female"), g, "Dilfuza Karimova", "+998 91 765 43 21", l("sample.mother"), 450000, mark],
    ["Bobur", "Rahimov", "90 555 11 22", "2010-09-03", l("sample.male"), g2, "Akbar Rahimov", "+998 93 222 33 44", l("sample.father"), "", mark],
    ["Madina", "Yusupova", "+998 97 333 44 55", "", "", "", "", "", "", "", mark],
  ];
  for (const r of samples) { const row = ws.addRow(r); row.font = { italic: true, color: { argb: "FF6B7280" } }; }
  ws.getColumn(3).numFmt = "@"; ws.getColumn(8).numFmt = "@";
  if (groups.length) {
    const list = wb.addWorksheet(l("groupsSheet"));
    list.addRow([l("col.group")]); groups.forEach((x) => list.addRow([x])); style(list, [34]);
    for (let r = 2; r <= 500; r++) ws.getCell(r, 6).dataValidation = { type: "list", allowBlank: true, showErrorMessage: false, formulae: [`'${l("groupsSheet")}'!$A$2:$A$${groups.length + 1}`] };
  }
  const help = wb.addWorksheet(l("helpSheet"));
  help.addRow([l("helpCol"), l("helpRequired"), l("helpDesc")]);
  for (const c of COLS) help.addRow([l(`col.${c}`), REQUIRED.includes(c) ? l("yes") : l("no"), l(`hint.${c}`)]);
  help.addRow([]); help.addRow([l("helpGroups")]); help.addRow([l("helpSamples")]);
  style(help, [22, 12, 90]);
  return toBuffer(wb);
}

export interface ErrorRow { rowNo: number; cells: string[]; status: string; reason: string }
/** The rows that were NOT imported, in the original columns plus status and reason, so the file can be fixed and uploaded again. */
export async function buildErrorsFile(l: L, headerRow: string[], rows: ErrorRow[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(l("errorsSheet"));
  ws.addRow([...headerRow, l("rowNo"), l("status"), l("reason")]);
  style(ws, [...headerRow.map(() => 18), 8, 14, 50]);
  for (const r of rows) ws.addRow([...headerRow.map((_, i) => r.cells[i] ?? ""), r.rowNo, r.status, r.reason]);
  headerRow.forEach((_, i) => { ws.getColumn(i + 1).numFmt = "@"; }); // a leading + or 0 survives
  return toBuffer(wb);
}

export interface CredentialRow { name: string; phone: string; group: string; parentName: string; parentPhone: string; parentPassword: string; password: string; warnings: string }
/** Students (and new parents) with their one-time passwords, for the admin to hand out. Built in memory and sent once, never stored. */
export async function buildCredentialsFile(l: L, rows: CredentialRow[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(l("credSheet"));
  ws.addRow([l("credWarning")]);
  ws.mergeCells(1, 1, 1, 8);
  const w = ws.getRow(1); w.font = { bold: true, color: { argb: "FFB3205C" } }; w.alignment = { wrapText: true, vertical: "middle" }; w.height = 36;
  ws.addRow([l("credName"), l("credPhone"), l("credPassword"), l("credGroup"), l("credParent"), l("credParentPhone"), l("credParentPassword"), l("credWarnings")]);
  const h = ws.getRow(2); h.font = { bold: true, color: { argb: "FFFFFFFF" } }; h.eachCell((c) => { c.fill = HEAD_FILL; });
  [28, 18, 18, 24, 24, 18, 18, 30].forEach((x, i) => { ws.getColumn(i + 1).width = x; });
  for (const r of rows) ws.addRow([r.name, r.phone, r.password, r.group, r.parentName, r.parentPhone, r.parentPassword, r.warnings]);
  ws.getColumn(2).numFmt = "@"; ws.getColumn(6).numFmt = "@";
  return toBuffer(wb);
}
