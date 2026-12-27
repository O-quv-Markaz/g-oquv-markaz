import "server-only";
import type { Prisma } from "@prisma/client";
import { flattenMetadata, parseMetadata } from "./audit-core";
import { db } from "./db";
import { rangeInstants } from "./report-core";
import { normalizeSearch } from "./search";

export const AUDIT_PAGE = 30;
export interface AuditFilters { actor?: string; action?: string; entityType?: string; from?: string; to?: string; q?: string; page?: number }
const dateKey = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);

export function auditWhere(f: AuditFilters): Prisma.AuditLogWhereInput {
  const and: Prisma.AuditLogWhereInput[] = [];
  if (f.actor) and.push({ actorId: f.actor });
  if (f.action) and.push({ action: f.action });
  if (f.entityType) and.push({ entityType: f.entityType });
  const from = dateKey(f.from), to = dateKey(f.to);
  if (from) and.push({ createdAt: { gte: rangeInstants(from, from).gte } });
  if (to) and.push({ createdAt: { lt: rangeInstants(to, to).lt } });
  if (f.q?.trim()) { const q = f.q.trim().slice(0, 80); and.push({ OR: [{ action: { contains: q, mode: "insensitive" } }, { entityId: { contains: q, mode: "insensitive" } }, { entityType: { contains: q, mode: "insensitive" } }, { metadata: { contains: q, mode: "insensitive" } }, { actor: { nameSearch: { contains: normalizeSearch(q) } } }] }); }
  return and.length ? { AND: and } : {};
}
export async function listAudit(f: AuditFilters) {
  const where = auditWhere(f), page = Math.max(1, f.page ?? 1);
  const [total, rows] = await Promise.all([db.auditLog.count({ where }), db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * AUDIT_PAGE, take: AUDIT_PAGE, include: { actor: { select: { fullName: true, role: true } } } })]);
  return { total, page, pages: Math.max(1, Math.ceil(total / AUDIT_PAGE)), rows: rows.map((r) => ({ id: r.id, at: r.createdAt.toISOString(), actorId: r.actorId, actor: r.actor.fullName, role: r.actor.role, action: r.action, entityType: r.entityType, entityId: r.entityId, metadata: parseMetadata(r.metadata) })) };
}
export async function auditOptions() {
  const [actions, types, actors] = await Promise.all([
    db.auditLog.findMany({ distinct: ["action"], select: { action: true }, orderBy: { action: "asc" }, take: 300 }),
    db.auditLog.findMany({ distinct: ["entityType"], select: { entityType: true }, orderBy: { entityType: "asc" }, take: 100 }),
    db.auditLog.findMany({ distinct: ["actorId"], select: { actorId: true, actor: { select: { fullName: true } } }, take: 300 }),
  ]);
  return { actions: actions.map((a) => a.action), types: types.map((t) => t.entityType), actors: actors.map((a) => ({ id: a.actorId, name: a.actor.fullName })).sort((a, b) => a.name.localeCompare(b.name)) };
}
export async function auditRowsForExport(f: AuditFilters, limit: number) {
  const rows = await db.auditLog.findMany({ where: auditWhere(f), orderBy: { createdAt: "desc" }, take: limit + 1, include: { actor: { select: { fullName: true } } } });
  return { truncated: rows.length > limit, rows: rows.slice(0, limit).map((r) => ({ at: r.createdAt, actor: r.actor.fullName, action: r.action, entityType: r.entityType, entityId: r.entityId, details: flattenMetadata(parseMetadata(r.metadata)) })) };
}
