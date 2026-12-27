import "server-only";
import { getTranslations } from "next-intl/server";
import { audit } from "./audit";
import { getCenterProfile } from "./center-profile";
import { buildReport } from "./report-db";
import { REPORT_KINDS, normalizeRange, type ReportKind } from "./report-core";
import { reportSheets, type Localizer } from "./report-format";
import { weekdayName } from "./weekday";
import { localDateKey } from "./schedule";
import { can } from "./permissions";
import type { CurrentUser } from "./session";
import { getNow } from "./now";
import { limitRows, scopeColumns, type ExportCol, type ExportSheet } from "./export-core";

export async function localizer(locale: string): Promise<Localizer> {
  const [t, tq] = await Promise.all([getTranslations({ locale, namespace: "rep" }), getTranslations({ locale, namespace: "onboarding.q" })]);
  return { t: (k, v) => t(k as never, v as never), has: (k) => t.has(k as never), tq: (k) => tq(k as never), hasQ: (k) => tq.has(k as never), weekday: (wd) => weekdayName(locale, wd, "long") };
}
export const safeLocale = (l: string | null | undefined) => (l === "en" || l === "ru" ? l : "uz");

/** Phone numbers are for the admin only. */
export const mayExportPhones = (user: Pick<CurrentUser, "id" | "role">) => can(user, "export:phones");
export const scopeFor = <C extends ExportCol>(user: Pick<CurrentUser, "id" | "role">, cols: C[]) => scopeColumns(cols, { phones: mayExportPhones(user) });

/** Audit entry of an export that contains personal data: who, what, filters, row count. */
export async function auditExport(user: Pick<CurrentUser, "id">, what: string, format: string, filters: Record<string, unknown>, rows: number, phones: boolean) {
  await audit({ actorId: user.id, action: `export.${what}`, entityType: "Export", entityId: what, metadata: { format, filters, rows, phones } });
}

export interface ReportExport { sheets: ExportSheet[]; rows: number; personal: boolean; filename: string; title: string; filters: Record<string, string> }
export async function reportExport(user: CurrentUser, p: URLSearchParams): Promise<ReportExport | null> {
  const kind = p.get("report") as ReportKind;
  if (!REPORT_KINDS.includes(kind)) return null;
  const locale = safeLocale(p.get("locale")), now = getNow();
  const range = normalizeRange(p.get("from") ?? undefined, p.get("to") ?? undefined, localDateKey(now));
  const filters = { ...range, groupId: p.get("group") || undefined, teacherId: user.role === "ADMIN" ? p.get("teacher") || undefined : undefined };
  const result = await buildReport(user, kind, filters, now); // authorizes (finance: admin only) and scopes (teacher: own groups)
  if (!result) return null;
  const L = await localizer(locale), center = await getCenterProfile();
  const sheets = reportSheets(result, L).map((s) => ({ ...s, rows: limitRows(s.rows).rows }));
  const rows = sheets.reduce((n, s) => n + s.rows.length, 0);
  return { sheets, rows, personal: result.personal, filename: `${center.name}-${kind}-${range.from}_${range.to}`, title: L.t(`tabs.${kind}`), filters: { from: range.from, to: range.to, group: filters.groupId ?? "", teacher: filters.teacherId ?? "" } };
}
