import "server-only";
import { audit } from "./audit";
import { announcementSchema, sortAnnouncements, stateOf, visibleToStudent, visibleToTeacher } from "./announcement-core";
import { activeGroupIds } from "./content-access";
import { db } from "./db";
import { notifyMany } from "./notifications";
import { enqueueForGuardians } from "./outbox";
import { can } from "./permissions";
import type { CurrentUser } from "./session";

type U = Pick<CurrentUser, "id" | "role"> & { status?: string };
export type AnnErr = { ok: false; code: "forbidden" | "notFound" | "invalid"; errors?: Record<string, string> };

/** The recipients of an announcement. Students must have an ACTIVE account (and, for groups, an ACTIVE enrollment). */
export async function audienceUserIds(a: { audience: string; groupIds: string[] }): Promise<string[]> {
  switch (a.audience) {
    case "ALL_STUDENTS": return (await db.user.findMany({ where: { role: "STUDENT", status: "ACTIVE" }, select: { id: true } })).map((u) => u.id);
    case "GROUPS": return (await db.enrollment.findMany({ where: { groupId: { in: a.groupIds }, status: "ACTIVE", student: { status: "ACTIVE" } }, select: { studentId: true }, distinct: ["studentId"] })).map((e) => e.studentId);
    case "TEACHERS": return (await db.user.findMany({ where: { role: "TEACHER", status: "ACTIVE" }, select: { id: true } })).map((u) => u.id);
    case "EVERYONE": return (await db.user.findMany({ where: { status: "ACTIVE" }, select: { id: true } })).map((u) => u.id);
    default: return [];
  }
}

/**
 * Sends the in-app notifications of every announcement that is published, due, not expired and not notified yet.
 * Idempotent: the notifiedAt flag is claimed with a conditional update first, so two callers never double-send.
 * Called on publish, lazily when announcements are read, and by /api/cron/finalize.
 */
export async function publishDue(now: Date): Promise<number> {
  const due = await db.announcement.findMany({ where: { status: "PUBLISHED", notifiedAt: null, OR: [{ publishAt: null }, { publishAt: { lte: now } }], AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }] }, include: { groups: { select: { groupId: true } } } });
  let sent = 0;
  for (const a of due) {
    const claim = await db.announcement.updateMany({ where: { id: a.id, notifiedAt: null }, data: { notifiedAt: now } });
    if (claim.count === 0) continue;
    const ids = await audienceUserIds({ audience: a.audience, groupIds: a.groups.map((g) => g.groupId) });
    const payload = { id: a.id, title: a.title.slice(0, 120) };
    sent += await notifyMany(ids, "ANNOUNCEMENT", payload, { telegram: a.sendTelegram }); // Telegram only when the publisher chose it
    if (a.sendTelegram) { // ... and then also to the guardians of the students in the audience
      const kids = await db.user.findMany({ where: { id: { in: ids }, role: "STUDENT" }, select: { id: true } });
      for (const k of kids) await enqueueForGuardians(k.id, "ANNOUNCEMENT", payload, `ann:${a.id}:${k.id}`);
    }
  }
  return sent;
}

export async function saveAnnouncement(user: U, raw: unknown, id: string | null, now: Date): Promise<{ ok: true; id: string } | AnnErr> {
  if (!can(user, "announcement:create")) return { ok: false, code: "forbidden" };
  const p = announcementSchema.safeParse(raw);
  if (!p.success) return { ok: false, code: "invalid", errors: Object.fromEntries(p.error.issues.map((i) => [String(i.path[0] ?? "form"), i.message])) };
  const d = p.data;
  const existing = id ? await db.announcement.findUnique({ where: { id } }) : null;
  if (id && (!existing || !can(user, "announcement:edit", { createdById: existing.createdById }))) return { ok: false, code: "notFound" };
  // audience: admin any; a teacher only GROUPS made of their OWN groups
  const groups = d.audience === "GROUPS" ? await db.group.findMany({ where: { id: { in: d.groupIds }, status: { not: "ARCHIVED" } }, select: { id: true, teacherId: true } }) : [];
  if (d.audience === "GROUPS" && groups.length !== new Set(d.groupIds).size) return { ok: false, code: "invalid", errors: { groupIds: "invalid" } };
  if (!can(user, "announcement:audience", { audience: d.audience, targetTeacherIds: groups.map((g) => g.teacherId) }) && user.role !== "ADMIN") return { ok: false, code: "forbidden", errors: { audience: "forbidden" } };
  const status = d.mode === "draft" ? "DRAFT" : "PUBLISHED";
  const publishAt = d.mode === "now" ? now : d.mode === "schedule" ? d.publishAt : d.publishAt;
  const data = { title: d.title, body: d.body, audience: d.audience, pinned: d.pinned, sendTelegram: d.sendTelegram, status, publishAt, expiresAt: d.expiresAt, ...(existing && existing.status === "PUBLISHED" && status === "PUBLISHED" ? {} : { notifiedAt: null as Date | null }) };
  const saved = await db.$transaction(async (tx) => {
    const a = existing ? await tx.announcement.update({ where: { id: existing.id }, data }) : await tx.announcement.create({ data: { ...data, createdById: user.id } });
    await tx.announcementGroup.deleteMany({ where: { announcementId: a.id } });
    if (d.audience === "GROUPS") await tx.announcementGroup.createMany({ data: groups.map((g) => ({ announcementId: a.id, groupId: g.id })) });
    if (status === "PUBLISHED") await audit({ actorId: user.id, action: "announcement.publish", entityType: "Announcement", entityId: a.id, metadata: { audience: d.audience, scheduled: d.mode === "schedule" } }, tx);
    return a;
  });
  if (status === "PUBLISHED") await publishDue(now);
  return { ok: true, id: saved.id };
}

export async function setAnnouncementStatus(user: U, id: string, status: "ARCHIVED" | "DRAFT"): Promise<{ ok: true } | AnnErr> {
  const a = await db.announcement.findUnique({ where: { id } });
  if (!a || !can(user, "announcement:edit", { createdById: a.createdById })) return { ok: false, code: "notFound" };
  await db.announcement.update({ where: { id }, data: { status } });
  return { ok: true };
}
export async function deleteAnnouncement(user: U, id: string): Promise<{ ok: true } | AnnErr> {
  const a = await db.announcement.findUnique({ where: { id } });
  if (!a || !can(user, "announcement:edit", { createdById: a.createdById })) return { ok: false, code: "notFound" };
  await db.$transaction(async (tx) => { await tx.announcement.delete({ where: { id } }); await audit({ actorId: user.id, action: "announcement.delete", entityType: "Announcement", entityId: id, metadata: { title: a.title } }, tx); });
  return { ok: true };
}

/** Staff list: admin sees all, a teacher only their own. "Read by X of Y" comes from the notification read state. */
export async function staffAnnouncements(user: U, now: Date) {
  await publishDue(now);
  const rows = await db.announcement.findMany({ where: user.role === "ADMIN" ? {} : { createdById: user.id }, orderBy: { createdAt: "desc" }, take: 200, include: { groups: { select: { group: { select: { name: true } } } }, createdBy: { select: { fullName: true } } } });
  const counts = await Promise.all(rows.map(async (a) => {
    if (!a.notifiedAt) return { total: 0, read: 0 };
    const where = { type: "ANNOUNCEMENT", payload: { contains: `"id":"${a.id}"` } };
    const [total, read] = await Promise.all([db.notification.count({ where }), db.notification.count({ where: { ...where, readAt: { not: null } } })]);
    return { total, read };
  }));
  return rows.map((a, i) => ({ id: a.id, title: a.title, audience: a.audience, groups: a.groups.map((g) => g.group.name), pinned: a.pinned, state: stateOf(a, now), publishAt: a.publishAt?.toISOString() ?? null, expiresAt: a.expiresAt?.toISOString() ?? null, author: a.createdBy.fullName, mine: a.createdById === user.id, read: counts[i]!.read, total: counts[i]!.total }));
}
export async function announcementForEditor(user: U, id: string) {
  const a = await db.announcement.findUnique({ where: { id }, include: { groups: { select: { groupId: true } } } });
  return a && can(user, "announcement:edit", { createdById: a.createdById }) ? a : null;
}
/** Announcements addressed to this student (pinned first). Expired and not-yet-due ones are never returned. */
export async function studentAnnouncements(user: U, now: Date, limit = 50) {
  if (user.role !== "STUDENT") return [];
  await publishDue(now);
  const groups = await activeGroupIds(user.id);
  const rows = await db.announcement.findMany({
    where: { status: "PUBLISHED", AND: [{ OR: [{ publishAt: null }, { publishAt: { lte: now } }] }, { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, { OR: [{ audience: { in: ["ALL_STUDENTS", "EVERYONE"] } }, { audience: "GROUPS", groups: { some: { groupId: { in: groups } } } }] }] },
    include: { groups: { select: { groupId: true } }, createdBy: { select: { fullName: true } } }, take: 200,
  });
  return sortAnnouncements(rows.filter((a) => visibleToStudent({ ...a, groupIds: a.groups.map((g) => g.groupId) }, groups, now) && can(user, "announcement:read", { entitled: true }))).slice(0, limit)
    .map((a) => ({ id: a.id, title: a.title, body: a.body, pinned: a.pinned, publishAt: (a.publishAt ?? a.createdAt).toISOString(), expiresAt: a.expiresAt?.toISOString() ?? null, author: a.createdBy.fullName }));
}
/** Announcements for staff members (audience TEACHERS / EVERYONE), shown read-only above their own list. */
export async function teacherInbox(user: U, now: Date) {
  if (user.role !== "TEACHER") return [];
  const rows = await db.announcement.findMany({ where: { status: "PUBLISHED", audience: { in: ["TEACHERS", "EVERYONE"] }, createdById: { not: user.id } }, orderBy: { createdAt: "desc" }, take: 20, include: { createdBy: { select: { fullName: true } } } });
  return sortAnnouncements(rows.filter((a) => visibleToTeacher(a, now))).map((a) => ({ id: a.id, title: a.title, body: a.body, pinned: a.pinned, author: a.createdBy.fullName }));
}
