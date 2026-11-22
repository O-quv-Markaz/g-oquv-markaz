import "server-only";
import { getDebtors, scopeOf } from "./billing-views";
import { capacityState } from "./capacity";
import { db } from "./db";
import { can } from "./permissions";
import type { CurrentUser } from "./session";

export type AttentionKey = "overdue" | "flagged" | "noGroup" | "overCapacity" | "quizzesClosing" | "announcementsScheduled" | "payrollApproval";
export interface AttentionItem { key: AttentionKey; count: number; href: string }
const DAY = 86_400_000;

/**
 * The admin "needs attention" card: counts with links. Admin sees the center; a teacher gets the subset for their OWN groups
 * (no "students without a group", which is a center-wide matter).
 */
export async function attentionItems(user: Pick<CurrentUser, "id" | "role">, now: Date): Promise<AttentionItem[]> {
  if (!can(user, "attention:view")) return [];
  const admin = user.role === "ADMIN";
  const own = admin ? {} : { teacherId: user.id };
  const [debtors, flagged, noGroup, groups, quizzes, scheduled, payroll] = await Promise.all([
    getDebtors(scopeOf(user), now, { bucket: "overdue" }).then((d) => d.counts.overdue),
    db.attendance.count({ where: { OR: [{ checkInReviewStatus: "PENDING" }, { checkOutReviewStatus: "PENDING" }], group: own } }),
    admin ? db.user.count({ where: { role: "STUDENT", status: "ACTIVE", enrollments: { none: { status: "ACTIVE" } } } }) : Promise.resolve(0),
    db.group.findMany({ where: { status: "ACTIVE", ...own }, select: { capacity: true, _count: { select: { enrollments: { where: { status: "ACTIVE" } } } } } }),
    db.quiz.count({ where: { status: "PUBLISHED", closesAt: { gt: now, lte: new Date(now.getTime() + 3 * DAY) }, ...(admin ? {} : { createdById: user.id }) } }),
    db.announcement.count({ where: { status: "PUBLISHED", notifiedAt: null, publishAt: { gt: now }, ...(admin ? {} : { createdById: user.id }) } }),
    can(user, "payroll:manage") ? db.payrollStatement.count({ where: { status: "DRAFT" } }) : Promise.resolve(0), // statements waiting for approval (admin only)
  ]);
  const over = groups.filter((g) => capacityState(g._count.enrollments, g.capacity).over).length;
  const items: AttentionItem[] = [
    { key: "overdue", count: debtors, href: "/admin/debtors" },
    { key: "flagged", count: flagged, href: "/admin/attendance" },
    ...(admin ? [{ key: "noGroup" as const, count: noGroup, href: "/admin/students?nogroup=1" }] : []),
    { key: "overCapacity", count: over, href: "/admin/groups" },
    { key: "quizzesClosing", count: quizzes, href: "/admin/quizzes?status=PUBLISHED" },
    { key: "announcementsScheduled", count: scheduled, href: "/admin/announcements" },
    ...(admin ? [{ key: "payrollApproval" as const, count: payroll, href: "/admin/payroll" }] : []),
  ];
  return items;
}
