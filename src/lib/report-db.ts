import "server-only";
import { diffDays } from "./billing-core";
import { loadCancelled } from "./attendance-db";
import { db } from "./db";
import { can } from "./permissions";
import {
  agingSummary, attendanceTally, averageLateness, countBy, maxAbsentRun, monthOfInstant, monthsBetween, percentOf, rangeInstants, sumByMonth,
  type ReportFilters, type ReportKind, type ReportResult, type Section,
} from "./report-core";
import { weekdayOfKey, localDateKey } from "./schedule";
import type { CurrentUser } from "./session";

type U = Pick<CurrentUser, "id" | "role">;
export const REPORT_ROW_LIMIT = 100_000;
const SMALL = 200; // rows shown in "top / lowest" style tables

/** Groups the viewer may report on: admin any (optionally filtered), a teacher only their OWN groups. */
export async function reportGroups(user: U, f: Pick<ReportFilters, "groupId" | "teacherId">) {
  const where = user.role === "ADMIN" ? { ...(f.groupId ? { id: f.groupId } : {}), ...(f.teacherId ? { teacherId: f.teacherId } : {}) } : { teacherId: user.id, ...(f.groupId ? { id: f.groupId } : {}) };
  return db.group.findMany({ where, orderBy: { name: "asc" }, select: { id: true, name: true, level: true, teacherId: true, teacher: { select: { fullName: true } } } });
}
export const canReport = (user: U, kind: ReportKind) => can(user, kind === "finance" ? "report:finance" : "report:view");

const sec = (s: Section): Section => s;
const WD = [1, 2, 3, 4, 5, 6, 0]; // Monday first

// ================================================================ attendance
async function attendanceReport(user: U, f: ReportFilters): Promise<Section[]> {
  const groups = await reportGroups(user, f);
  const ids = groups.map((g) => g.id);
  const gById = new Map(groups.map((g) => [g.id, g]));
  const recs = ids.length ? await db.attendance.findMany({ where: { groupId: { in: ids }, lessonDate: { gte: f.from, lte: f.to } }, orderBy: [{ lessonDate: "asc" }, { startTime: "asc" }], take: REPORT_ROW_LIMIT, select: { studentId: true, groupId: true, scheduleId: true, lessonDate: true, startTime: true, status: true, lateMinutes: true, student: { select: { fullName: true } } } }) : [];
  const cancelled = ids.length ? await loadCancelled(ids, f.from, f.to) : new Map<string, string>();
  const cancelledBy = countBy([...cancelled.keys()], (k) => k.split("|")[0]);
  const lessonsHeld = (rs: typeof recs) => new Set(rs.map((r) => `${r.groupId}|${r.scheduleId}|${r.lessonDate}`)).size;

  const byGroup = groups.map((g) => { const rs = recs.filter((r) => r.groupId === g.id); const t = attendanceTally(rs); return { group: g.name, lessons: lessonsHeld(rs), present: t.present, absent: t.absent, excused: t.excused, rate: t.rate }; }).sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));
  const byWeekday = WD.map((wd) => { const rs = recs.filter((r) => weekdayOfKey(r.lessonDate) === wd); const t = attendanceTally(rs); return { weekday: wd, records: t.total, present: t.present, rate: t.rate }; });
  const slots = [...new Set(recs.map((r) => r.startTime))].sort();
  const bySlot = slots.map((s) => { const rs = recs.filter((r) => r.startTime === s); const t = attendanceTally(rs); return { slot: s, records: t.total, present: t.present, rate: t.rate }; });
  const teacherIds = [...new Set(groups.map((g) => g.teacherId ?? ""))];
  const byTeacher = teacherIds.map((tid) => {
    const gs = groups.filter((g) => (g.teacherId ?? "") === tid), rs = recs.filter((r) => gs.some((g) => g.id === r.groupId));
    return { teacher: gs[0]?.teacher?.fullName ?? "–", held: lessonsHeld(rs), cancelled: gs.reduce((n, g) => n + (cancelledBy.get(g.id) ?? 0), 0), rate: attendanceTally(rs).rate };
  });
  const perStudent = new Map<string, typeof recs>();
  for (const r of recs) perStudent.set(r.studentId, [...(perStudent.get(r.studentId) ?? []), r]);
  const students = [...perStudent.entries()].map(([sid, rs]) => { const t = attendanceTally(rs); return { student: rs[0]!.student.fullName, group: gById.get(rs[rs.length - 1]!.groupId)?.name ?? "", lessons: t.total, present: t.present, absent: t.absent, rate: t.rate, run: maxAbsentRun(rs.map((r) => r.status)), sid }; });
  const lowest = students.filter((s) => s.lessons >= 3).sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101)).slice(0, 20);
  const streaks = students.filter((s) => s.run >= 3).sort((a, b) => b.run - a.run).slice(0, SMALL);
  const late = groups.map((g) => ({ group: g.name, minutes: averageLateness(recs.filter((r) => r.groupId === g.id)) })).filter((x) => x.minutes !== null);
  return [
    sec({ id: "attByGroup", columns: [{ key: "group" }, { key: "lessons", type: "number" }, { key: "present", type: "number" }, { key: "absent", type: "number" }, { key: "excused", type: "number" }, { key: "rate", type: "percent" }], rows: byGroup, chart: { kind: "bar", x: "group", y: ["rate"] } }),
    sec({ id: "attByWeekday", columns: [{ key: "weekday", type: "number" }, { key: "records", type: "number" }, { key: "present", type: "number" }, { key: "rate", type: "percent" }], rows: byWeekday, chart: { kind: "bar", x: "weekday", y: ["rate"] } }),
    sec({ id: "attBySlot", columns: [{ key: "slot" }, { key: "records", type: "number" }, { key: "present", type: "number" }, { key: "rate", type: "percent" }], rows: bySlot, chart: { kind: "bar", x: "slot", y: ["rate"] } }),
    sec({ id: "attByTeacher", columns: [{ key: "teacher" }, { key: "held", type: "number" }, { key: "cancelled", type: "number" }, { key: "rate", type: "percent" }], rows: byTeacher, chart: { kind: "bar", x: "teacher", y: ["held", "cancelled"] } }),
    sec({ id: "attLowest", columns: [{ key: "student" }, { key: "group" }, { key: "lessons", type: "number" }, { key: "present", type: "number" }, { key: "rate", type: "percent" }], rows: lowest }),
    sec({ id: "attStreaks", columns: [{ key: "student" }, { key: "group" }, { key: "run", type: "number" }, { key: "absent", type: "number" }], rows: streaks }),
    sec({ id: "attLate", columns: [{ key: "group" }, { key: "minutes", type: "number" }], rows: late, chart: { kind: "bar", x: "group", y: ["minutes"] } }),
  ];
}

// ================================================================ students
const parseAns = (raw: string): string[] => { try { const v = JSON.parse(raw); return Array.isArray(v) ? v.map(String) : typeof v === "string" ? [v] : []; } catch { return []; } };
async function studentsReport(user: U, f: ReportFilters): Promise<Section[]> {
  const groups = await reportGroups(user, f);
  const scoped = user.role === "TEACHER" || !!f.groupId || !!f.teacherId;
  const gids = groups.map((g) => g.id);
  const enrolls = await db.enrollment.findMany({ where: scoped ? { groupId: { in: gids } } : {}, select: { studentId: true, status: true, joinedAt: true, leftAt: true, group: { select: { level: true } } }, take: REPORT_ROW_LIMIT });
  const studentIds = scoped ? [...new Set(enrolls.map((e) => e.studentId))] : undefined;
  const users = await db.user.findMany({ where: { role: "STUDENT", ...(studentIds ? { id: { in: studentIds } } : {}) }, select: { id: true, fullName: true, status: true, createdAt: true, enrollments: { where: { status: "ACTIVE" }, select: { id: true } } }, take: REPORT_ROW_LIMIT });
  const r = rangeInstants(f.from, f.to);
  const inR = (d: Date) => d >= r.gte && d < r.lt;
  const months = monthsBetween(f.from, f.to);
  const regs = countBy(users.filter((u) => inR(u.createdAt)), (u) => monthOfInstant(u.createdAt));
  const enr = countBy(enrolls.filter((e) => inR(e.joinedAt)), (e) => monthOfInstant(e.joinedAt));
  const left = countBy(enrolls.filter((e) => e.status === "LEFT" && e.leftAt && inR(e.leftAt)), (e) => monthOfInstant(e.leftAt!));
  const statusCounts = ["ACTIVE", "INACTIVE", "ARCHIVED"].map((s) => ({ status: s, count: users.filter((u) => u.status === s).length }));
  const noGroup = users.filter((u) => u.status === "ACTIVE" && u.enrollments.length === 0);
  const levelOf = new Map<string, string>();
  for (const e of enrolls) if (e.status === "ACTIVE") levelOf.set(e.studentId, e.group.level ?? "–");
  const byLevel = [...countBy([...levelOf.values()], (x) => x)].map(([level, count]) => ({ level, count })).sort((a, b) => a.level.localeCompare(b.level));
  const answers = await db.onboardingAnswer.findMany({ where: { questionKey: { in: ["reasons", "futureGoal", "studyTime", "targetLevel"] }, userId: { in: users.map((u) => u.id) } }, select: { questionKey: true, value: true } });
  const survey = (key: string) => [...countBy(answers.filter((a) => a.questionKey === key).flatMap((a) => parseAns(a.value)), (x) => x)].map(([answer, count]) => ({ answer, count })).sort((a, b) => b.count - a.count);
  return [
    sec({ id: "stuRegEnr", columns: [{ key: "month" }, { key: "registrations", type: "number" }, { key: "enrollments", type: "number" }], rows: months.map((m) => ({ month: m, registrations: regs.get(m) ?? 0, enrollments: enr.get(m) ?? 0 })), chart: { kind: "bar", x: "month", y: ["registrations", "enrollments"] } }),
    sec({ id: "stuStatus", columns: [{ key: "status" }, { key: "count", type: "number" }], rows: statusCounts, chart: { kind: "pie", x: "status", y: ["count"] } }),
    sec({ id: "stuNoGroup", columns: [{ key: "student" }, { key: "registered", type: "date" }], rows: noGroup.slice(0, SMALL).map((u) => ({ student: u.fullName, registered: localDateKey(u.createdAt) })) }),
    sec({ id: "stuLevel", columns: [{ key: "level" }, { key: "count", type: "number" }], rows: byLevel, chart: { kind: "bar", x: "level", y: ["count"] } }),
    sec({ id: "stuLeft", columns: [{ key: "month" }, { key: "left", type: "number" }], rows: months.map((m) => ({ month: m, left: left.get(m) ?? 0 })), chart: { kind: "bar", x: "month", y: ["left"] } }),
    sec({ id: "stuReasons", columns: [{ key: "answer" }, { key: "count", type: "number" }], rows: survey("reasons"), chart: { kind: "bar", x: "answer", y: ["count"] } }),
    sec({ id: "stuGoals", columns: [{ key: "answer" }, { key: "count", type: "number" }], rows: survey("futureGoal"), chart: { kind: "bar", x: "answer", y: ["count"] } }),
    sec({ id: "stuStudyTime", columns: [{ key: "answer" }, { key: "count", type: "number" }], rows: survey("studyTime"), chart: { kind: "pie", x: "answer", y: ["count"] } }),
    sec({ id: "stuTarget", columns: [{ key: "answer" }, { key: "count", type: "number" }], rows: survey("targetLevel"), chart: { kind: "bar", x: "answer", y: ["count"] } }),
  ];
}

// ================================================================ finance (admin only)
async function financeReport(f: ReportFilters, today: string): Promise<Section[]> {
  const groups = await reportGroups({ id: "", role: "ADMIN" }, f);
  const gById = new Map(groups.map((g) => [g.id, g]));
  const gids = groups.map((g) => g.id);
  const filtered = !!(f.groupId || f.teacherId);
  const r = rangeInstants(f.from, f.to);
  const allocs = await db.paymentAllocation.findMany({ where: { payment: { status: "ACTIVE", paidAt: r }, ...(filtered ? { invoice: { groupId: { in: gids } } } : {}) }, select: { amount: true, payment: { select: { method: true, paidAt: true } }, invoice: { select: { groupId: true } } }, take: REPORT_ROW_LIMIT });
  const pays = filtered ? [] : await db.payment.findMany({ where: { status: "ACTIVE", paidAt: r }, select: { amount: true, method: true, paidAt: true }, take: REPORT_ROW_LIMIT });
  const items = filtered ? allocs.map((a) => ({ at: a.payment.paidAt, amount: a.amount, method: a.payment.method, groupId: a.invoice.groupId })) : pays.map((p) => ({ at: p.paidAt, amount: p.amount, method: p.method, groupId: null as string | null }));
  const months = monthsBetween(f.from, f.to);
  const byMonth = sumByMonth(items);
  const sumBy = <T extends string>(key: (i: (typeof items)[number]) => T | null) => { const m = new Map<T, number>(); for (const i of items) { const k = key(i); if (k !== null) m.set(k, (m.get(k) ?? 0) + i.amount); } return m; };
  const method = [...sumBy((i) => i.method)].map(([m, amount]) => ({ method: m, amount })).sort((a, b) => b.amount - a.amount);
  // by group / by teacher: money allocated to the invoices of that group (a payment can be split over several groups)
  const allAllocs = filtered ? allocs : await db.paymentAllocation.findMany({ where: { payment: { status: "ACTIVE", paidAt: r } }, select: { amount: true, invoice: { select: { groupId: true } } }, take: REPORT_ROW_LIMIT });
  const perGroup = new Map<string, number>();
  for (const a of allAllocs) perGroup.set(a.invoice.groupId, (perGroup.get(a.invoice.groupId) ?? 0) + a.amount);
  const allGroups = filtered ? groups : await db.group.findMany({ select: { id: true, name: true, level: true, teacherId: true, teacher: { select: { fullName: true } } } });
  const gMap = new Map(allGroups.map((g) => [g.id, g]));
  const byGroup = [...perGroup].map(([gid, amount]) => ({ group: gMap.get(gid)?.name ?? gById.get(gid)?.name ?? "–", amount })).sort((a, b) => b.amount - a.amount);
  const perTeacher = new Map<string, number>();
  for (const [gid, amount] of perGroup) { const t = gMap.get(gid)?.teacher?.fullName ?? "–"; perTeacher.set(t, (perTeacher.get(t) ?? 0) + amount); }
  const byTeacher = [...perTeacher].map(([teacher, amount]) => ({ teacher, amount })).sort((a, b) => b.amount - a.amount);
  // expected (invoices due in the range) vs collected (allocated to those invoices so far)
  const invs = await db.invoice.findMany({ where: { dueDate: { gte: f.from, lte: f.to }, ...(filtered ? { groupId: { in: gids } } : {}) }, select: { dueDate: true, amount: true, paidAmount: true }, take: REPORT_ROW_LIMIT });
  const expected = months.map((m) => { const x = invs.filter((i) => i.dueDate.startsWith(m)); const exp = x.reduce((n, i) => n + i.amount, 0), col = x.reduce((n, i) => n + i.paidAmount, 0); return { month: m, expected: exp, collected: col, percent: percentOf(col, exp) }; });
  // debt aging and top debtors: unpaid / partial invoices already due
  const open = await db.invoice.findMany({ where: { status: { not: "PAID" }, dueDate: { lt: today }, ...(filtered ? { groupId: { in: gids } } : {}) }, select: { studentId: true, dueDate: true, amount: true, paidAmount: true, student: { select: { fullName: true } } }, take: REPORT_ROW_LIMIT });
  const openRows = open.map((i) => ({ studentId: i.studentId, name: i.student.fullName, dueDate: i.dueDate, outstanding: i.amount - i.paidAmount }));
  const aging = agingSummary(openRows, today);
  const perDebtor = new Map<string, { student: string; amount: number; oldest: string }>();
  for (const i of openRows) { if (i.outstanding <= 0) continue; const d = perDebtor.get(i.studentId) ?? { student: i.name, amount: 0, oldest: i.dueDate }; d.amount += i.outstanding; if (i.dueDate < d.oldest) d.oldest = i.dueDate; perDebtor.set(i.studentId, d); }
  const top = [...perDebtor.values()].sort((a, b) => b.amount - a.amount).slice(0, 20).map((d) => ({ student: d.student, amount: d.amount, days: diffDays(d.oldest, today) }));
  // prepayment credit: money received and not allocated to any invoice yet
  const credit = await db.payment.findMany({ where: { status: "ACTIVE" }, select: { amount: true, allocations: { select: { amount: true } } } });
  const totalCredit = credit.reduce((n, p) => n + Math.max(0, p.amount - p.allocations.reduce((x, a) => x + a.amount, 0)), 0);
  const total = items.reduce((n, i) => n + i.amount, 0);
  return [
    sec({ id: "finMonth", columns: [{ key: "month" }, { key: "amount", type: "money" }], rows: months.map((m) => ({ month: m, amount: byMonth.get(m) ?? 0 })), chart: { kind: "bar", x: "month", y: ["amount"] } }),
    sec({ id: "finMethod", columns: [{ key: "method" }, { key: "amount", type: "money" }], rows: method, chart: { kind: "pie", x: "method", y: ["amount"] } }),
    sec({ id: "finGroup", columns: [{ key: "group" }, { key: "amount", type: "money" }], rows: byGroup, chart: { kind: "bar", x: "group", y: ["amount"] } }),
    sec({ id: "finTeacher", columns: [{ key: "teacher" }, { key: "amount", type: "money" }], rows: byTeacher, chart: { kind: "bar", x: "teacher", y: ["amount"] } }),
    sec({ id: "finExpected", columns: [{ key: "month" }, { key: "expected", type: "money" }, { key: "collected", type: "money" }, { key: "percent", type: "percent" }], rows: expected, chart: { kind: "bar", x: "month", y: ["expected", "collected"] } }),
    sec({ id: "finAging", columns: [{ key: "bucket" }, { key: "students", type: "number" }, { key: "invoices", type: "number" }, { key: "amount", type: "money" }], rows: aging, chart: { kind: "bar", x: "bucket", y: ["amount"] } }),
    sec({ id: "finDebtors", columns: [{ key: "student" }, { key: "amount", type: "money" }, { key: "days", type: "number" }], rows: top }),
    sec({ id: "finTotals", columns: [{ key: "metric" }, { key: "amount", type: "money" }], rows: [{ metric: "collected", amount: total }, { metric: "credit", amount: totalCredit }] }),
  ];
}

// ================================================================ learning
async function learningReport(user: U, f: ReportFilters): Promise<Section[]> {
  const groups = await reportGroups(user, f);
  const scoped = user.role === "TEACHER" || !!f.groupId || !!f.teacherId;
  const gids = groups.map((g) => g.id);
  const members = scoped ? (await db.enrollment.findMany({ where: { groupId: { in: gids }, status: "ACTIVE" }, select: { studentId: true } })).map((e) => e.studentId) : null;
  const uidFilter = members ? { in: [...new Set(members)] } : undefined;
  const r = rangeInstants(f.from, f.to);
  // courses: students who finished every published lesson / students who started
  const courses = await db.course.findMany({ where: { status: "PUBLISHED", ...(scoped ? { OR: [{ visibility: "ALL" }, { groups: { some: { groupId: { in: gids } } } }] } : {}) }, select: { id: true, title: true, units: { select: { lessons: { where: { status: "PUBLISHED" }, select: { id: true } } } } }, take: 200 });
  const prog = await db.lessonProgress.findMany({ where: { completedAt: { not: null }, ...(uidFilter ? { studentId: uidFilter } : {}) }, select: { studentId: true, lessonId: true }, take: REPORT_ROW_LIMIT });
  const started = await db.lessonProgress.findMany({ where: uidFilter ? { studentId: uidFilter } : {}, select: { studentId: true, lessonId: true }, take: REPORT_ROW_LIMIT });
  const courseRows = courses.map((c) => {
    const lessons = new Set(c.units.flatMap((u) => u.lessons.map((l) => l.id)));
    const st = new Set(started.filter((p) => lessons.has(p.lessonId)).map((p) => p.studentId));
    const done = new Map<string, number>(); for (const p of prog) if (lessons.has(p.lessonId)) done.set(p.studentId, (done.get(p.studentId) ?? 0) + 1);
    const finished = [...done.values()].filter((n) => n >= lessons.size && lessons.size > 0).length;
    return { course: c.title, lessons: lessons.size, started: st.size, finished, rate: percentOf(finished, st.size) };
  });
  const mats = user.role === "ADMIN" || !scoped ? await db.material.findMany({ where: { status: "PUBLISHED" }, orderBy: { viewCount: "desc" }, take: 10, select: { title: true, type: true, viewCount: true, downloadCount: true } }) : await db.material.findMany({ where: { status: "PUBLISHED", OR: [{ visibility: "ALL" }, { groups: { some: { groupId: { in: gids } } } }] }, orderBy: { viewCount: "desc" }, take: 10, select: { title: true, type: true, viewCount: true, downloadCount: true } });
  const attempts = await db.quizAttempt.findMany({ where: { status: { not: "IN_PROGRESS" }, submittedAt: r, ...(uidFilter ? { studentId: uidFilter } : {}) }, select: { quizId: true, percent: true, passed: true, quiz: { select: { title: true } } }, take: REPORT_ROW_LIMIT });
  const quizIds = [...new Set(attempts.map((a) => a.quizId))];
  const quizRows = quizIds.map((qid) => { const xs = attempts.filter((a) => a.quizId === qid); return { quiz: xs[0]!.quiz.title, attempts: xs.length, average: Math.round(xs.reduce((n, a) => n + a.percent, 0) / xs.length), passRate: percentOf(xs.filter((a) => a.passed).length, xs.length) }; }).sort((a, b) => b.attempts - a.attempts);
  const study = await db.studyActivity.groupBy({ by: ["userId"], where: { date: { gte: f.from, lte: f.to }, ...(uidFilter ? { userId: uidFilter } : {}) }, _sum: { seconds: true } });
  const totalMinutes = Math.round(study.reduce((n, s) => n + (s._sum.seconds ?? 0), 0) / 60);
  const duels = await db.challenge.count({ where: { status: "COMPLETED", completedAt: r, ...(uidFilter ? { OR: [{ challengerId: uidFilter }, { opponentId: uidFilter }] } : {}) } });
  const xp = await db.xpEvent.groupBy({ by: ["userId"], where: { voidedAt: null, createdAt: r, ...(uidFilter ? { userId: uidFilter } : {}) }, _sum: { points: true } });
  const topIds = [...new Set([...study.sort((a, b) => (b._sum.seconds ?? 0) - (a._sum.seconds ?? 0)).slice(0, 10).map((s) => s.userId), ...xp.sort((a, b) => (b._sum.points ?? 0) - (a._sum.points ?? 0)).slice(0, 10).map((x) => x.userId)])];
  const names = new Map((await db.user.findMany({ where: { id: { in: topIds } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  const mins = new Map(study.map((s) => [s.userId, Math.round((s._sum.seconds ?? 0) / 60)])), xpBy = new Map(xp.map((x) => [x.userId, x._sum.points ?? 0]));
  const active = topIds.map((id) => ({ student: names.get(id) ?? "–", minutes: mins.get(id) ?? 0, xp: xpBy.get(id) ?? 0 })).sort((a, b) => b.minutes + b.xp - (a.minutes + a.xp)).slice(0, 10);
  return [
    sec({ id: "lrnCourses", columns: [{ key: "course" }, { key: "lessons", type: "number" }, { key: "started", type: "number" }, { key: "finished", type: "number" }, { key: "rate", type: "percent" }], rows: courseRows, chart: { kind: "bar", x: "course", y: ["rate"] } }),
    sec({ id: "lrnMaterials", columns: [{ key: "title" }, { key: "type" }, { key: "viewCount", type: "number" }, { key: "downloadCount", type: "number" }], rows: mats, chart: { kind: "bar", x: "title", y: ["viewCount"] } }),
    sec({ id: "lrnQuizzes", columns: [{ key: "quiz" }, { key: "attempts", type: "number" }, { key: "average", type: "percent" }, { key: "passRate", type: "percent" }], rows: quizRows, chart: { kind: "bar", x: "quiz", y: ["average", "passRate"] } }),
    sec({ id: "lrnTotals", columns: [{ key: "metric" }, { key: "value", type: "number" }], rows: [{ metric: "studyMinutes", value: totalMinutes }, { metric: "duels", value: duels }] }),
    sec({ id: "lrnActive", columns: [{ key: "student" }, { key: "minutes", type: "number" }, { key: "xp", type: "number" }], rows: active, chart: { kind: "bar", x: "student", y: ["minutes", "xp"] } }),
  ];
}

/** One entry point for the screen, the print page and the exports: the same authorization and the same scope everywhere. */
export async function buildReport(user: U, kind: ReportKind, f: ReportFilters, now: Date): Promise<ReportResult | null> {
  if (!canReport(user, kind)) return null;
  const today = localDateKey(now);
  const sections = kind === "attendance" ? await attendanceReport(user, f) : kind === "students" ? await studentsReport(user, f) : kind === "finance" ? await financeReport(f, today) : await learningReport(user, f);
  // names of students appear in these tables: personal data, so exports are audited
  const personal = kind !== "finance" ? true : sections.some((s) => s.id === "finDebtors" && s.rows.length > 0);
  return { report: kind, from: f.from, to: f.to, sections, personal };
}
