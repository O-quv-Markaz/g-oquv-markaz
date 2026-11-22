import "server-only";
import { getTranslations } from "next-intl/server";
import { getSheet } from "./attendance-views";
import { getDebtors, paymentsAnd, scopeOf, type DebtorBucket } from "./billing-views";
import { getCenterProfile } from "./center-profile";
import { db } from "./db";
import { EXPORT_ROW_LIMIT, type ExportCol, type ExportSheet } from "./export-core";
import { mayExportPhones, safeLocale, scopeFor } from "./export-scope";
import { getNow } from "./now";
import { can } from "./permissions";
import { listTeachers, studentListWhere } from "./queries";
import { localDateKey } from "./schedule";
import type { CurrentUser } from "./session";

export type ListKind = "students" | "payments" | "debtors" | "attendance" | "teachers";
export const LIST_KINDS: readonly ListKind[] = ["students", "payments", "debtors", "attendance", "teachers"];
export interface ListExport { sheets: ExportSheet[]; rows: number; truncated: boolean; filename: string; filters: Record<string, string>; phones: boolean }
const sp = (p: URLSearchParams, k: string) => p.get(k) || undefined;

/** Builds one list export. Authorization and scope are exactly those of the screen (shared WHERE builders); phone columns are dropped for non-admins. */
export async function buildListExport(user: CurrentUser, kind: ListKind, p: URLSearchParams): Promise<ListExport | null> {
  const locale = safeLocale(p.get("locale")), now = getNow();
  const [t, center] = await Promise.all([getTranslations({ locale, namespace: "rep.list" }), getCenterProfile()]);
  const phones = mayExportPhones(user);
  const h = (k: string) => t(k as never);
  const done = (name: string, columns: ExportCol[], rows: Record<string, unknown>[], filters: Record<string, string>): ListExport => ({ sheets: [{ name, columns: scopeFor(user, columns).map((c) => ({ ...c, header: h(c.key) })), rows: rows.slice(0, EXPORT_ROW_LIMIT) }], rows: Math.min(rows.length, EXPORT_ROW_LIMIT), truncated: rows.length > EXPORT_ROW_LIMIT, filename: `${center.name}-${kind}-${localDateKey(now)}`, filters, phones });
  const status = (s: string) => (t.has(`status_${s}` as never) ? t(`status_${s}` as never) : s);

  if (kind === "students") {
    if (!can(user, "student:list") || !can(user, "export:list")) return null;
    const params = { q: sp(p, "q"), status: sp(p, "status"), group: sp(p, "group"), level: sp(p, "level"), nogroup: sp(p, "nogroup"), sort: sp(p, "sort") };
    const rows = await db.user.findMany({ where: studentListWhere(user, params), orderBy: { nameSearch: "asc" }, take: EXPORT_ROW_LIMIT + 1, select: { fullName: true, phone: true, guardianPhone: true, status: true, createdAt: true, enrollments: { where: { status: "ACTIVE" }, select: { group: { select: { name: true, level: true } } } } } });
    return done(h("sheetStudents"), [{ key: "name", header: "" }, { key: "status", header: "" }, { key: "groups", header: "" }, { key: "levels", header: "" }, { key: "registered", header: "", type: "date" }, { key: "phone", header: "", personal: "phone" }, { key: "guardianPhone", header: "", personal: "phone" }],
      rows.map((r) => ({ name: r.fullName, status: status(r.status), groups: r.enrollments.map((e) => e.group.name).join(", "), levels: [...new Set(r.enrollments.map((e) => e.group.level).filter(Boolean))].join(", "), registered: r.createdAt, phone: r.phone, guardianPhone: r.guardianPhone ?? "" })), params as Record<string, string>);
  }
  if (kind === "payments") {
    if (!can(user, "billing:list") || !can(user, "export:list")) return null;
    const scope = scopeOf(user);
    const f = { from: sp(p, "from"), to: sp(p, "to"), method: sp(p, "method"), groupId: sp(p, "group"), receiverId: sp(p, "receiver"), status: sp(p, "status"), q: sp(p, "q") };
    const and = paymentsAnd(scope, f);
    const where = f.status === "ACTIVE" || f.status === "VOIDED" ? { AND: [...and, { status: f.status }] } : { AND: and };
    const rows = await db.payment.findMany({ where, orderBy: [{ paidAt: "desc" }, { receiptNo: "desc" }], take: EXPORT_ROW_LIMIT + 1, include: { student: { select: { fullName: true, enrollments: { where: { status: "ACTIVE" }, select: { group: { select: { name: true } } } } } }, receivedBy: { select: { fullName: true } } } });
    return done(h("sheetPayments"), [{ key: "receipt", header: "", type: "number" }, { key: "date", header: "", type: "datetime" }, { key: "student", header: "" }, { key: "groups", header: "" }, { key: "amount", header: "", type: "money" }, { key: "method", header: "" }, { key: "status", header: "" }, { key: "receivedBy", header: "" }, { key: "note", header: "" }],
      rows.map((r) => ({ receipt: r.receiptNo, date: r.paidAt, student: r.student.fullName, groups: r.student.enrollments.map((e) => e.group.name).join(", "), amount: r.amount, method: t.has(`methods.${r.method}` as never) ? t(`methods.${r.method}` as never) : r.method, status: status(r.status), receivedBy: r.receivedBy.fullName, note: r.status === "VOIDED" ? `${r.voidReason ?? ""}` : r.note ?? "" })), f as Record<string, string>);
  }
  if (kind === "debtors") {
    if (!can(user, "billing:list") || !can(user, "export:list")) return null;
    const bucket = (["overdue", "dueSoon", "paidMonth", "all"].includes(p.get("bucket") ?? "") ? p.get("bucket") : "overdue") as DebtorBucket;
    const d = await getDebtors(scopeOf(user), now, { bucket, groupId: sp(p, "group") });
    return done(h("sheetDebtors"), [{ key: "student", header: "" }, { key: "groups", header: "" }, { key: "amount", header: "", type: "money" }, { key: "dueDate", header: "", type: "date" }, { key: "daysLate", header: "", type: "number" }, { key: "lastPayment", header: "", type: "date" }, { key: "invoices", header: "", type: "number" }, { key: "phone", header: "", personal: "phone" }, { key: "guardianPhone", header: "", personal: "phone" }],
      d.rows.map((r) => ({ student: r.fullName, groups: r.groups.join(", "), amount: r.amount, dueDate: r.dueDate, daysLate: r.daysLate, lastPayment: r.lastPaymentAt ? new Date(r.lastPaymentAt) : null, invoices: r.invoices, phone: r.phone, guardianPhone: r.guardianPhone ?? "" })), { bucket, group: sp(p, "group") ?? "" });
  }
  if (kind === "teachers") {
    if (!can(user, "teacher:list") || !can(user, "export:list")) return null; // admin only
    const rows = await listTeachers({ q: sp(p, "q"), status: sp(p, "status") });
    return done(h("sheetTeachers"), [{ key: "name", header: "" }, { key: "status", header: "" }, { key: "groupsCount", header: "", type: "number" }, { key: "studentsCount", header: "", type: "number" }, { key: "email", header: "" }, { key: "phone", header: "", personal: "phone" }],
      rows.map((r) => ({ name: r.fullName, status: status(r.status), groupsCount: r.groups, studentsCount: r.students, email: r.email ?? "", phone: r.phone })), { q: sp(p, "q") ?? "", status: sp(p, "status") ?? "" });
  }
  // attendance sheet of one group and month
  const groupId = p.get("group") ?? "", month = /^\d{4}-\d{2}$/.test(p.get("month") ?? "") ? p.get("month")! : localDateKey(now).slice(0, 7);
  const g = await db.group.findUnique({ where: { id: groupId }, select: { id: true, teacherId: true } });
  if (!g || !can(user, "attendance:read", { teacherId: g.teacherId }) || !can(user, "export:list")) return null; // teacher: own groups only
  const sheet = await getSheet(groupId, month, now);
  if (!sheet) return null;
  const mark: Record<string, string> = { present: "P", late: "L", absent: "A", excused: "E", cancelled: "–", notyet: "", na: "" };
  const cols: ExportCol[] = [{ key: "student", header: h("student") }, ...sheet.lessons.map((l) => ({ key: l.key, header: `${l.dateKey.slice(8)}.${l.dateKey.slice(5, 7)} ${l.startTime}` })), { key: "percent", header: h("percent"), type: "percent" as const }];
  const rows = sheet.students.map((s) => ({ student: s.name, ...Object.fromEntries(sheet.lessons.map((l) => [l.key, mark[s.cells[l.key]?.state ?? "na"] ?? ""])), percent: s.percent }));
  return { sheets: [{ name: `${sheet.groupName} ${month}`, columns: cols, rows }], rows: rows.length, truncated: false, filename: `${center.name}-${h("sheetAttendance")}-${sheet.groupName}-${month}`, filters: { group: groupId, month }, phones };
}
