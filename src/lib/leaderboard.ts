import "server-only";
import { db } from "./db";
import { can, type Actor } from "./permissions";
import { levelForXp, periodStart, publicName, type LeaderboardPeriod } from "./xp-core";

export type BoardScope = "group" | "center";
export interface BoardRow { userId: string; name: string; avatarUrl: string | null; level: number; xp: number; rank: number; you: boolean }
export interface BoardResult {
  period: LeaderboardPeriod;
  scope: BoardScope;
  groupId: string | null;
  groups: { id: string; name: string }[];
  top: BoardRow[];
  me: (BoardRow & { gapToNext: number | null; nextName: string | null }) | null;
  total: number;
  fullNames: boolean;
}
export type BoardViewer = Actor & { fullName?: string };

export interface Candidate { userId: string; fullName: string; avatarUrl: string | null; visible: boolean; level: number; xp: number; reachedAt: number }
const TTL_MS = 60_000;
// stored on globalThis: Next bundles pages, route handlers and server actions separately, and each bundle would otherwise get its own cache
const g = globalThis as unknown as { __lbCache?: Map<string, { at: number; list: Candidate[] }> };
const cache = (g.__lbCache ??= new Map());
/** Called after XP is awarded or a privacy switch changes (single instance, like the rate limiter). */
export function clearLeaderboardCache() { cache.clear(); }

/** Groups the viewer may look at: a student's own ACTIVE groups, a teacher's own groups, every non-archived group for an admin. */
export async function boardGroups(viewer: Actor): Promise<{ id: string; name: string; teacherId: string | null; memberIds: string[] }[]> {
  const where =
    viewer.role === "STUDENT" ? { status: "ACTIVE", enrollments: { some: { studentId: viewer.id, status: "ACTIVE" } } }
    : viewer.role === "TEACHER" ? { status: { not: "ARCHIVED" }, teacherId: viewer.id }
    : { status: { not: "ARCHIVED" } };
  const gs = await db.group.findMany({ where, orderBy: { name: "asc" }, select: { id: true, name: true, teacherId: true, enrollments: { where: { status: "ACTIVE" }, select: { studentId: true } } } });
  return gs.map((g) => ({ id: g.id, name: g.name, teacherId: g.teacherId, memberIds: g.enrollments.map((e) => e.studentId) }));
}

async function candidates(period: LeaderboardPeriod, scope: BoardScope, groupId: string | null, now: Date): Promise<Candidate[]> {
  const start = periodStart(period, now);
  const key = `${period}|${scope}|${groupId ?? ""}|${start?.getTime() ?? 0}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.list;
  // only ACTIVE students; in group scope only those with an ACTIVE enrollment (left / transferred / archived are excluded)
  const users = await db.user.findMany({
    where: scope === "group"
      ? { role: "STUDENT", status: "ACTIVE", enrollments: { some: { groupId: groupId!, status: "ACTIVE" } } }
      : { role: "STUDENT", status: "ACTIVE" },
    select: { id: true, fullName: true, avatarUrl: true, leaderboardVisible: true, createdAt: true, stats: { select: { totalXp: true } } },
  });
  const ids = users.map((u) => u.id);
  const sums = ids.length
    ? await db.xpEvent.groupBy({ by: ["userId"], where: { userId: { in: ids }, voidedAt: null, ...(start ? { createdAt: { gte: start } } : {}) }, _sum: { points: true }, _max: { createdAt: true } })
    : [];
  const byUser = new Map(sums.map((s) => [s.userId, s]));
  const list: Candidate[] = users.map((u) => {
    const s = byUser.get(u.id);
    return { userId: u.id, fullName: u.fullName, avatarUrl: u.avatarUrl, visible: u.leaderboardVisible, level: levelForXp(u.stats?.totalXp ?? 0), xp: s?._sum.points ?? 0, reachedAt: s?._max.createdAt?.getTime() ?? u.createdAt.getTime() };
  }).sort((a, b) => b.xp - a.xp || a.reachedAt - b.reachedAt || a.userId.localeCompare(b.userId));
  cache.set(key, { at: Date.now(), list });
  if (cache.size > 60) cache.delete(cache.keys().next().value!);
  return list;
}

/** Pure shaping step (unit-tested): privacy rules + ranks + "You" row, applied to an already sorted candidate list. */
export function shapeBoard(list: Candidate[], viewerId: string, staff: boolean, limit = 20) {
  const shown = staff ? list : list.filter((c) => c.visible || c.userId === viewerId);
  const rows: BoardRow[] = shown.map((c, i) => ({ userId: c.userId, name: staff ? c.fullName : publicName(c.fullName), avatarUrl: c.avatarUrl, level: c.level, xp: c.xp, rank: i + 1, you: c.userId === viewerId }));
  // an opted-out student is in the list only for themselves (private rank); others never see them
  const top = rows.slice(0, limit);
  const idx = rows.findIndex((r) => r.you);
  const me = idx >= 0 ? { ...rows[idx]!, gapToNext: idx > 0 ? rows[idx - 1]!.xp - rows[idx]!.xp + 1 : null, nextName: idx > 0 ? rows[idx - 1]!.name : null } : null;
  return { top, me, total: rows.length };
}

/** Authorizes and loads one leaderboard. Returns null when the viewer may not see it. */
export async function loadBoard(viewer: Actor, q: { period: LeaderboardPeriod; scope: BoardScope; groupId?: string | null }, now: Date): Promise<BoardResult | null> {
  const groups = await boardGroups(viewer);
  let scope = q.scope;
  if (viewer.role === "TEACHER") scope = "group"; // teachers: own groups only
  let groupId: string | null = null;
  if (scope === "group") {
    const g = groups.find((x) => x.id === q.groupId) ?? groups[0];
    if (!g) return { period: q.period, scope, groupId: null, groups: [], top: [], me: null, total: 0, fullNames: can(viewer, "leaderboard:fullNames") };
    if (!can(viewer, "leaderboard:group", { teacherId: g.teacherId, memberIds: g.memberIds })) return null;
    groupId = g.id;
  } else if (!can(viewer, "leaderboard:center")) return null;
  const list = await candidates(q.period, scope, groupId, now);
  const staff = can(viewer, "leaderboard:fullNames");
  const { top, me, total } = shapeBoard(list, viewer.id, staff);
  return { period: q.period, scope, groupId, groups: groups.map((g) => ({ id: g.id, name: g.name })), top, me, total, fullNames: staff };
}

/** XP the student earned on each day (Mon..Sun) of the current Tashkent week, for the dashboard chart. */
export async function weeklyXp(userId: string, now: Date): Promise<{ dayKey: string; xp: number }[]> {
  const { weekStart, dayKeyOf } = await import("./xp-core");
  const { addDays } = await import("./billing-core");
  const start = weekStart(now);
  const first = dayKeyOf(new Date(start.getTime() + 3600_000));
  const rows = await db.xpEvent.groupBy({ by: ["dayKey"], where: { userId, voidedAt: null, dayKey: { gte: first } }, _sum: { points: true } });
  const by = new Map(rows.map((r) => [r.dayKey, r._sum.points ?? 0]));
  return Array.from({ length: 7 }, (_, i) => { const k = addDays(first, i); return { dayKey: k, xp: by.get(k) ?? 0 }; });
}

/** Dashboard widget: top 5 of this week (own group, or the whole center without a group) plus the student's own row. */
export async function dashboardBoard(viewer: Actor, now: Date) {
  let b = await loadBoard(viewer, { period: "week", scope: "group" }, now);
  if (b && b.groups.length === 0) b = await loadBoard(viewer, { period: "week", scope: "center" }, now);
  if (!b) return { rows: [] as BoardRow[], me: null as BoardResult["me"] };
  const rows = b.top.slice(0, 5);
  return { rows, me: b.me && !rows.some((r) => r.you) ? b.me : null };
}
