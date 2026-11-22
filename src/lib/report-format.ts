import type { ExportCol, ExportSheet } from "./export-core";
import type { Cell, ReportResult, Row, Section } from "./report-core";

/** Translator hooks so the screen, the print page and the exports show exactly the same words. */
export interface Localizer {
  /** namespace "rep" */ t: (key: string, values?: Record<string, string | number>) => string;
  has: (key: string) => boolean;
  /** namespace "onboarding.q" */ tq: (key: string) => string;
  hasQ: (key: string) => boolean;
  weekday: (wd: number) => string;
}
const SURVEY: Record<string, string> = { stuReasons: "reasons", stuGoals: "futureGoal", stuStudyTime: "studyTime", stuTarget: "targetLevel" };
const BUCKET: Record<string, string> = { "1-7": "d1_7", "8-30": "d8_30", "31+": "d31p" };

function display(section: string, col: string, v: Cell, L: Localizer): Cell {
  if (v === null || v instanceof Date || v === "") return v;
  if (col === "weekday" && typeof v === "number") return L.weekday(v);
  const word = (ns: string, code: string) => (L.has(`v.${ns}.${code}`) ? L.t(`v.${ns}.${code}`) : code);
  if (typeof v === "string") {
    if (col === "method") return word("method", v);
    if (col === "status") return word("status", v);
    if (col === "metric") return word("metric", v);
    if (col === "bucket") return word("bucket", BUCKET[v] ?? v);
    if (col === "type") return word("mtype", v);
    if (col === "answer" && SURVEY[section]) { const k = `${SURVEY[section]}.options.${v}`; return L.hasQ(k) ? L.tq(k) : v; }
  }
  return v;
}
export interface LocalSection { id: string; title: string; columns: { key: string; header: string; type?: string }[]; rows: Row[]; chart?: Section["chart"] }
export function localizeSection(s: Section, L: Localizer): LocalSection {
  return {
    id: s.id, title: L.t(`s.${s.id}`), chart: s.chart,
    columns: s.columns.map((c) => ({ key: c.key, header: L.t(`c.${c.key}`), type: c.type })),
    rows: s.rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, display(s.id, k, v, L)]))),
  };
}
export function reportSheets(r: ReportResult, L: Localizer): ExportSheet[] {
  return r.sections.map((s) => { const l = localizeSection(s, L); return { name: l.title, columns: l.columns.map((c): ExportCol => ({ key: c.key, header: c.header, type: (c.type as ExportCol["type"]) ?? "text" })), rows: l.rows }; });
}
