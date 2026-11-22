import "server-only";
import { PassThrough, Readable } from "node:stream";
import ExcelJS from "exceljs";
import { CSV_BOM, NUM_FMT, cellText, contentDisposition, csvLine, sheetName, toDate, type ExportSheet } from "./export-core";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const headers = (filename: string, type: string) => ({ "Content-Type": type, "Content-Disposition": contentDisposition(filename), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });

/** CSV streamed in chunks (UTF-8 with BOM so Excel opens Uzbek / Russian text correctly). */
export function csvResponse(filename: string, sheets: ExportSheet[]): Response {
  const enc = new TextEncoder();
  const it = (function* () {
    yield CSV_BOM;
    for (let i = 0; i < sheets.length; i++) {
      const s = sheets[i]!;
      if (i > 0) yield "\r\n";
      if (sheets.length > 1) yield csvLine([s.name]);
      yield csvLine(s.columns.map((c) => c.header));
      let buf = "";
      for (const r of s.rows) { buf += csvLine(s.columns.map((c) => cellText(r[c.key], c.type))); if (buf.length > 32_000) { yield buf; buf = ""; } }
      if (buf) yield buf;
    }
  })();
  const stream = new ReadableStream<Uint8Array>({ pull(c) { const n = it.next(); if (n.done) c.close(); else c.enqueue(enc.encode(n.value)); } });
  return new Response(stream, { headers: headers(filename, "text/csv; charset=utf-8") });
}

/** XLSX written with exceljs' streaming writer: rows are committed as they are produced. Numbers and dates are real cell values with number formats. */
export function xlsxResponse(filename: string, sheets: ExportSheet[], meta: { title: string; creator: string }): Response {
  const pass = new PassThrough();
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: pass, useStyles: true, useSharedStrings: false });
  wb.creator = meta.creator; wb.title = meta.title; wb.created = new Date();
  void (async () => {
    try {
      const used = new Set<string>();
      for (const s of sheets) {
        const ws = wb.addWorksheet(sheetName(s.name, used), { views: [{ state: "frozen", ySplit: 1 }] });
        ws.columns = s.columns.map((c) => ({ header: c.header, key: c.key, width: c.width ?? Math.min(48, Math.max(12, c.header.length + 4)), style: NUM_FMT[c.type ?? "text"] ? { numFmt: NUM_FMT[c.type ?? "text"] } : {} }));
        ws.getRow(1).font = { bold: true }; ws.getRow(1).commit();
        for (const r of s.rows) {
          const row: Record<string, unknown> = {};
          for (const c of s.columns) {
            const v = r[c.key];
            row[c.key] = v === null || v === undefined || v === "" ? null : c.type === "date" || c.type === "datetime" ? (toDate(v) ?? v) : c.type === "number" || c.type === "money" || c.type === "percent" ? (typeof v === "number" ? v : Number(v)) : String(v);
          }
          ws.addRow(row).commit();
        }
        ws.commit();
      }
      await wb.commit();
    } catch (e) { pass.destroy(e as Error); }
  })();
  return new Response(Readable.toWeb(pass) as ReadableStream, { headers: headers(filename, XLSX) });
}
