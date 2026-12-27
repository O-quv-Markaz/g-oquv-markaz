import { normalizeUzPhone } from "./phone";

/**
 * Student import: pure parsing and validation (no database, no files). The server fills the context (groups, phones already in use)
 * and the same code runs for the preview and for the import, so both always agree.
 */
export const IMPORT_LIMITS = { bytes: 2 * 1024 * 1024, rows: 1000 } as const;
export const SAMPLE_MARK = "Namuna qator"; // rows of the template whose note starts like this are examples and are skipped
export const REQUIRED_COLS = ["firstName", "lastName", "phone"] as const;
export const COLS = ["firstName", "lastName", "phone", "dob", "gender", "group", "parentName", "parentPhone", "relation", "fee", "note"] as const;
export type Col = (typeof COLS)[number];
export type Cells = Partial<Record<Col, unknown>>;

/** "O'quvchi ismi*" -> "oquvchiismi": lower case, apostrophes / spaces / punctuation / asterisks removed (Latin and Cyrillic letters and digits stay). */
export function normHeader(s: unknown): string {
  return String(s ?? "").toLowerCase().replace(/[ʻʼ'’‘`´*]/g, "").replace(/[^\p{L}\p{N}]/gu, "");
}
const SYN: Record<Col, string[]> = {
  firstName: ["oquvchiismi", "ismi", "ism", "ismingiz", "firstname", "name", "имя", "имяученика"],
  lastName: ["oquvchifamiliyasi", "familiyasi", "familiya", "lastname", "surname", "фамилия", "фамилияученика"],
  phone: ["telefoni", "telefon", "telefonraqami", "oquvchitelefoni", "phone", "phonenumber", "телефон", "телефонученика"],
  dob: ["tugilgansanasi", "tugilgansana", "tugilgan", "tugilganyili", "birthdate", "dateofbirth", "dob", "датарождения", "рождения"],
  gender: ["jinsi", "jins", "gender", "sex", "пол"],
  group: ["guruhnomi", "guruh", "group", "groupname", "группа", "названиегруппы"],
  parentName: ["otaonaismi", "otaona", "otaonaismifamiliyasi", "parentname", "parent", "имяродителя", "родитель"],
  parentPhone: ["otaonatelefoni", "otaonatelefon", "parentphone", "телефонродителя"],
  relation: ["qarindoshlik", "qarindoshligi", "relation", "relationship", "кемприходится", "родство"],
  fee: ["oyliktolovsummasi", "oyliktolov", "tolovsummasi", "tolov", "fee", "monthlyfee", "сумма", "оплата", "суммаоплаты"],
  note: ["izoh", "izohlar", "note", "notes", "comment", "комментарий", "примечание"],
};
const SYN_INDEX = new Map<string, Col>(Object.entries(SYN).flatMap(([c, l]) => l.map((x) => [x, c as Col] as const)));

export interface HeaderMap { index: Partial<Record<Col, number>>; unknown: string[]; missing: Col[] }
/** Columns are recognised by their header, in any order. Unknown ones are reported (a warning), never fatal. */
export function mapHeaders(headers: unknown[]): HeaderMap {
  const index: Partial<Record<Col, number>> = {};
  const unknown: string[] = [];
  headers.forEach((h, i) => {
    const raw = cellText(h);
    if (!raw) return;
    const col = SYN_INDEX.get(normHeader(raw));
    if (col && index[col] === undefined) index[col] = i;
    else unknown.push(raw.slice(0, 40));
  });
  return { index, unknown, missing: REQUIRED_COLS.filter((c) => index[c] === undefined) };
}

/** A cell as text. Formula cells give their stored RESULT (nothing is ever evaluated); rich text, links and errors are flattened. */
export function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/\u00a0/g, " ").trim();
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("result" in o) return cellText(o.result);
    if (Array.isArray(o.richText)) return cellText(o.richText.map((r) => (r as { text?: string }).text ?? "").join(""));
    if ("text" in o) return cellText(o.text);
    if ("error" in o) return "";
  }
  return "";
}

// ------------------------------------------------------------------------------------------------ CSV
/** RFC 4180 reader (quotes, doubled quotes, CRLF); the delimiter (, ; or tab) is detected from the header line. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const count = (d: string) => firstLine.split(d).length - 1;
  const delim = [";", "\t", ","].sort((a, b) => count(b) - count(a))[0]!;
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (q) {
      if (c === '"') { if (src[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"' && cur === "") q = true;
    else if (c === delim) { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && src[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

/** What the bytes really are (the extension is only a hint that must agree): zip container (xlsx), plain text (csv) or something else. */
export function sniff(buf: Uint8Array): "xlsx" | "csv" | "other" {
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05) && (buf[3] === 0x04 || buf[3] === 0x06)) return "xlsx";
  if (buf.length >= 8 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) return "other"; // old binary .xls
  const head = buf.subarray(0, 4096);
  for (const b of head) if (b === 0 || (b < 9) || (b > 13 && b < 32 && b !== 27)) return "other";
  try { new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { return "other"; }
  return "csv";
}

// ------------------------------------------------------------------------------------------------ values
const pad = (n: number) => String(n).padStart(2, "0");
function ymd(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
/** Date of birth: a date cell, an Excel serial number, "dd.mm.yyyy", "dd/mm/yyyy", "dd-mm-yyyy" or "yyyy-mm-dd". Blank -> null; unreadable or implausible (age 4..100) -> "invalid". */
export function parseDob(v: unknown, now: Date): string | null | "invalid" {
  let key: string | null = null;
  if (v instanceof Date) key = Number.isNaN(v.getTime()) ? null : ymd(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  else {
    const s = cellText(v);
    if (!s) return null;
    let m: RegExpMatchArray | null;
    if (/^\d{4,6}(\.0+)?$/.test(s) && Number(s) > 1000 && Number(s) < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86_400_000); key = ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); }
    else if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) key = ymd(+m[1]!, +m[2]!, +m[3]!);
    else if ((m = s.match(/^(\d{1,2})[./\-](\d{1,2})[./\-](\d{4})$/))) key = ymd(+m[3]!, +m[2]!, +m[1]!);
  }
  if (!key) return "invalid";
  const age = (now.getTime() - new Date(`${key}T00:00:00Z`).getTime()) / (365.25 * 864e5);
  return age >= 4 && age <= 100 ? key : "invalid";
}
const norm = (s: string) => s.toLowerCase().replace(/[ʻʼ'’‘`´.]/g, "").replace(/\s+/g, " ").trim();
const MALE = new Set(["m", "male", "man", "boy", "erkak", "ogil", "ogil bola", "o‘g‘il", "мужской", "муж", "м"]);
const FEMALE = new Set(["f", "female", "woman", "girl", "ayol", "qiz", "qiz bola", "женский", "жен", "ж"]);
export function parseGender(v: unknown): "MALE" | "FEMALE" | null | "invalid" {
  const s = norm(cellText(v));
  if (!s) return null;
  return MALE.has(s) ? "MALE" : FEMALE.has(s) ? "FEMALE" : "invalid";
}
export type Relation = "FATHER" | "MOTHER" | "GUARDIAN";
const REL: Record<string, Relation> = { ota: "FATHER", dada: "FATHER", father: "FATHER", dad: "FATHER", отец: "FATHER", папа: "FATHER", ona: "MOTHER", mother: "MOTHER", mom: "MOTHER", мать: "MOTHER", мама: "MOTHER", vasiy: "GUARDIAN", guardian: "GUARDIAN", опекун: "GUARDIAN", boshqa: "GUARDIAN", aka: "GUARDIAN", opa: "GUARDIAN", buvi: "GUARDIAN", bobo: "GUARDIAN", other: "GUARDIAN" };
export function parseRelation(v: unknown): Relation | "invalid" {
  const s = norm(cellText(v));
  return !s ? "GUARDIAN" : REL[s] ?? "invalid";
}
/** Monthly fee in UZS: 450000, "450 000", "450,000", "450 000 soʻm". Blank -> null; negative, fractional or absurd -> "invalid". */
export function parseFee(v: unknown): number | null | "invalid" {
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 && v <= 100_000_000 ? v : "invalid";
  let s = cellText(v).toLowerCase();
  if (!s) return null;
  s = s.replace(/(so['ʻʼ’‘`]?m|sum|uzs|сум|som)\s*$/u, "").trim();
  if (/^\d{1,3}([ ,.']\d{3})+$/.test(s)) s = s.replace(/[ ,.']/g, "");
  else if (/^\d+([.,]0+)?$/.test(s)) s = s.replace(/[.,]0+$/, "");
  if (!/^\d+$/.test(s)) return "invalid";
  const n = Number(s);
  return n <= 100_000_000 ? n : "invalid";
}
export const cleanName = (s: string) => s.replace(/\s+/g, " ").trim();

// ------------------------------------------------------------------------------------------------ rows
export interface ImportGroup { id: string; name: string; status: string; capacity: number; active: number; monthlyFee: number }
export interface ImportContext {
  groups: ImportGroup[];
  /** phone -> role of the account that already uses it (students, parents, staff) */
  phones: ReadonlyMap<string, string>;
  now: Date;
}
export interface RawRow { rowNo: number; cells: Cells }
export type RowStatus = "READY" | "ERROR" | "DUPLICATE";
export interface RowData {
  fullName: string; phone: string; dob: string | null; gender: "MALE" | "FEMALE" | null; groupId: string | null; groupName: string | null;
  parent: { name: string; phone: string; relation: Relation; exists: boolean } | null; fee: number | null; groupFee: number | null; note: string | null;
}
export interface RowResult { rowNo: number; status: RowStatus; errors: string[]; warnings: string[]; name: string; phone: string; data: RowData | null }
export interface OverCapacity { groupId: string; name: string; capacity: number; active: number; adding: number }

const findGroup = (groups: ImportGroup[], name: string) => groups.filter((g) => norm(g.name) === norm(name));

export function validateRows(rows: RawRow[], ctx: ImportContext): { results: RowResult[]; overCapacity: OverCapacity[] } {
  const results: RowResult[] = [];
  const seen = new Set<string>(); // student phones met earlier in the file
  const studentPhonesInFile = new Set<string>();
  for (const r of rows) { const p = normalizeUzPhone(cellText(r.cells.phone)); if (p) studentPhonesInFile.add(p); }

  for (const { rowNo, cells } of rows) {
    const errors: string[] = [], warnings: string[] = [];
    const first = cleanName(cellText(cells.firstName)), last = cleanName(cellText(cells.lastName));
    const fullName = cleanName(`${first} ${last}`);
    if (!first) errors.push("firstNameRequired");
    if (!last) errors.push("lastNameRequired");
    if (fullName.length > 80) errors.push("nameLong");

    const rawPhone = cellText(cells.phone);
    let phone = "";
    if (!rawPhone) errors.push("phoneRequired");
    else { const n = normalizeUzPhone(rawPhone); if (!n) errors.push("phoneInvalid"); else phone = n; }

    const dob = parseDob(cells.dob, ctx.now);
    if (dob === "invalid") errors.push("dobInvalid");
    const gender = parseGender(cells.gender);
    if (gender === "invalid") errors.push("genderInvalid");

    let group: ImportGroup | null = null;
    const groupText = cellText(cells.group);
    if (groupText) {
      const hits = findGroup(ctx.groups, groupText);
      const open = hits.filter((g) => g.status !== "ARCHIVED");
      if (!hits.length) errors.push("groupNotFound");
      else if (open.length > 1) errors.push("groupAmbiguous");
      else if (!open.length) errors.push("groupArchived");
      else group = open[0]!;
    }

    // parent
    const parentName = cleanName(cellText(cells.parentName));
    const rawParentPhone = cellText(cells.parentPhone);
    let parent: RowData["parent"] = null;
    const relation = parseRelation(cells.relation);
    if (relation === "invalid") errors.push("relationInvalid");
    if (rawParentPhone) {
      // a bad parent phone never blocks the student: the student is imported, the parent is not linked and the row carries a warning
      const pp = normalizeUzPhone(rawParentPhone);
      if (!pp) warnings.push("parentPhoneInvalid");
      else {
        const role = ctx.phones.get(pp);
        if (pp === phone) warnings.push("parentSamePhone");
        else if (studentPhonesInFile.has(pp) || (role && role !== "PARENT")) warnings.push("parentPhoneNotParent");
        else if (!role && !parentName) warnings.push("parentNameRequired");
        else if (parentName.length > 80) warnings.push("parentNameLong");
        else if (relation !== "invalid") parent = { name: parentName, phone: pp, relation, exists: role === "PARENT" };
      }
    } else if (parentName) warnings.push("parentNoPhone");

    const fee = parseFee(cells.fee);
    if (fee === "invalid") errors.push("feeInvalid");
    const noteText = cellText(cells.note).slice(0, 300) || null;
    if (!group && typeof fee === "number") warnings.push("feeNoGroup");

    // duplicates: only meaningful for a readable phone, and reported separately from errors
    let status: RowStatus = errors.length ? "ERROR" : "READY";
    if (phone) {
      const role = ctx.phones.get(phone);
      if (seen.has(phone)) { errors.unshift("inFile"); status = "DUPLICATE"; }
      else if (role === "STUDENT") { errors.unshift("existsStudent"); status = "DUPLICATE"; }
      else if (role) { errors.unshift("phoneTaken"); status = "ERROR"; }
      if (!seen.has(phone) && status !== "DUPLICATE") seen.add(phone);
    }
    const ready = status === "READY";
    results.push({
      rowNo, status, errors, warnings, name: fullName, phone,
      data: ready ? { fullName, phone, dob: dob === "invalid" ? null : dob, gender: gender === "invalid" ? null : gender, groupId: group?.id ?? null, groupName: group?.name ?? null, parent, fee: typeof fee === "number" ? fee : null, groupFee: group?.monthlyFee ?? null, note: noteText } : null,
    });
  }

  // capacity: a warning on the rows that go beyond the free places, the import is never stopped
  const adding = new Map<string, number>();
  const over: OverCapacity[] = [];
  for (const r of results) {
    const g = r.data?.groupId ? ctx.groups.find((x) => x.id === r.data!.groupId) : null;
    if (!g) continue;
    const n = (adding.get(g.id) ?? 0) + 1;
    adding.set(g.id, n);
    if (g.active + n > g.capacity) r.warnings.push("overCapacity");
  }
  for (const [id, n] of adding) { const g = ctx.groups.find((x) => x.id === id)!; if (g.active + n > g.capacity) over.push({ groupId: id, name: g.name, capacity: g.capacity, active: g.active, adding: n }); }
  return { results, overCapacity: over };
}

export interface ImportSummary { total: number; ready: number; errors: number; duplicates: number; withWarnings: number }
export function summarize(results: RowResult[]): ImportSummary {
  return {
    total: results.length, ready: results.filter((r) => r.status === "READY").length, errors: results.filter((r) => r.status === "ERROR").length,
    duplicates: results.filter((r) => r.status === "DUPLICATE").length, withWarnings: results.filter((r) => r.status === "READY" && r.warnings.length).length,
  };
}
