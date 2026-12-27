import "server-only";
import { getStudentAttendance } from "./attendance-views";
import { getDebtors, getStudentBilling } from "./billing-views";
import { BT, allowedKeys, bt, money, pairs, type MenuKey } from "./bot-texts";
import { db } from "./db";
import { studentAnnouncements } from "./announcement-db";
import { homeworkProgressOf, studentAssignments } from "./homework-db";
import { childProgress } from "./parent-views";
import { activeChildIds } from "./parent-db";
import { pendingReceiptCount } from "./receipt-db";
import { localDateKey } from "./schedule";
import type { BotLang } from "./telegram-core";

/** The person behind a chat, loaded from the database on EVERY request (the chat -> user link is the only identity the bot trusts). */
export interface Actor { id: string; role: string; fullName: string; lang: BotLang }
const site = (lang: BotLang, path: string) => (process.env.APP_URL ? `\n${bt("moreOnSite", lang)} ${(process.env.APP_URL ?? "").replace(/\/$/, "")}/${lang}${path}` : "");
const dm = (iso: string | Date) => { const d = typeof iso === "string" ? new Date(iso) : iso; return `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
const dmOfKey = (k: string) => `${k.slice(8, 10)}.${k.slice(5, 7)}`;

/** The students whose data this person may see: a student sees themselves, a parent only ACTIVELY linked children, nobody else any. */
export async function studentsOf(a: Actor): Promise<{ id: string; fullName: string }[]> {
  if (a.role === "STUDENT") return [{ id: a.id, fullName: a.fullName }];
  if (a.role !== "PARENT") return [];
  const ids = await activeChildIds(a.id);
  return db.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true }, orderBy: { fullName: "asc" } });
}
const titled = (lang: BotLang, key: "scheduleTitle" | "homeworkTitle" | "gradesTitle" | "attTitle" | "payTitle" | "newsTitle" | "kidsTitle", many: boolean, name: string) => (many ? `${bt(key, lang)} · ${name}` : bt(key, lang));

// ---------------------------------------------------------------- views
async function schedule(a: Actor, kids: { id: string; fullName: string }[]): Promise<string> {
  const days = BT.weekdays[a.lang].split(",");
  const parts: string[] = [];
  for (const k of kids) {
    const rows = await db.groupSchedule.findMany({ where: { group: { status: "ACTIVE", enrollments: { some: { studentId: k.id, status: "ACTIVE" } } } }, select: { weekday: true, startTime: true, endTime: true, group: { select: { name: true, room: true } } } });
    const sorted = rows.sort((x, y) => ((x.weekday + 6) % 7) - ((y.weekday + 6) % 7) || x.startTime.localeCompare(y.startTime));
    parts.push([titled(a.lang, "scheduleTitle", kids.length > 1, k.fullName), ...(sorted.length ? sorted.map((r) => `• ${days[r.weekday]} ${r.startTime}–${r.endTime} · ${r.group.name}${r.group.room ? ` · ${bt("room", a.lang)} ${r.group.room}` : ""}`) : [bt("none", a.lang)])].join("\n"));
  }
  return parts.join("\n\n") + site(a.lang, a.role === "PARENT" ? "/parent" : "/schedule");
}
async function homework(a: Actor, kids: { id: string; fullName: string }[], now: Date): Promise<string> {
  const st = pairs(BT.hwStatus[a.lang]);
  const parts: string[] = [];
  for (const k of kids) {
    const rows = (await studentAssignments({ id: k.id, role: "STUDENT" } as never, now)).filter((r) => ["TODO", "OVERDUE", "RETURNED", "SUBMITTED", "LATE"].includes(r.status)).slice(0, 6);
    parts.push([titled(a.lang, "homeworkTitle", kids.length > 1, k.fullName), ...(rows.length ? rows.map((r) => `• ${r.title} — ${st[r.status]}${r.dueAt && ["TODO", "OVERDUE", "RETURNED"].includes(r.status) ? ` (${bt("hwDue", a.lang, { d: dm(new Date(r.dueAt.getTime() + 5 * 3600_000)) })})` : ""}`) : [bt("none", a.lang)])].join("\n"));
  }
  return parts.join("\n\n") + site(a.lang, a.role === "PARENT" ? `/parent/${kids[0]?.id ?? ""}/homework` : "/homework");
}
async function grades(a: Actor, kids: { id: string; fullName: string }[], now: Date): Promise<string> {
  const parts: string[] = [];
  for (const k of kids) {
    const [hw, prog, graded] = await Promise.all([homeworkProgressOf(k.id), childProgress(k.id), studentAssignments({ id: k.id, role: "STUDENT" } as never, now)]);
    const avg = hw.averagePercent;
    const lines = [titled(a.lang, "gradesTitle", kids.length > 1, k.fullName)];
    lines.push(bt("gradesHw", a.lang, { avg: avg === null ? "—" : `${Math.round(avg)}%`, done: hw.submitted, total: hw.total }));
    if (prog.quizAverage !== null) lines.push(bt("gradesQuiz", a.lang, { avg: prog.quizAverage }));
    for (const g of graded.filter((r) => r.status === "GRADED" && r.score !== null).slice(0, 4)) lines.push(`• ${g.title}: ${g.score}/${g.maxScore}`);
    parts.push(lines.join("\n"));
  }
  return parts.join("\n\n") + site(a.lang, a.role === "PARENT" ? `/parent/${kids[0]?.id ?? ""}?tab=progress` : "/homework");
}
async function attendance(a: Actor, kids: { id: string; fullName: string }[], now: Date): Promise<string> {
  const parts: string[] = [];
  for (const k of kids) {
    const d = await getStudentAttendance(k.id, localDateKey(now).slice(0, 7), now);
    parts.push([titled(a.lang, "attTitle", kids.length > 1, k.fullName), bt("attLine", a.lang, { p: d.totals.present, a: d.totals.absent, l: d.totals.late }), bt("attRate", a.lang, { r: d.percent === null ? "—" : `${d.percent}%` })].join("\n"));
  }
  return parts.join("\n\n") + site(a.lang, a.role === "PARENT" ? `/parent/${kids[0]?.id ?? ""}?tab=attendance` : "/attendance");
}
async function pay(a: Actor, kids: { id: string; fullName: string }[], now: Date): Promise<string> {
  const cur = bt("som", a.lang), parts: string[] = [];
  for (const k of kids) {
    const b = await getStudentBilling(k.id, now);
    const lines = [titled(a.lang, "payTitle", kids.length > 1, k.fullName), b.totalOutstanding > 0 ? bt("payDebt", a.lang, { debt: money(b.totalOutstanding), cur }) : bt("payClear", a.lang)];
    if (b.overdueAmount > 0) lines.push(bt("payOverdue", a.lang, { x: money(b.overdueAmount), cur }));
    if (b.next) lines.push(bt("payNext", a.lang, { d: dmOfKey(b.next.dueDate), x: money(b.next.outstanding), cur }));
    if (b.credit > 0) lines.push(bt("payCredit", a.lang, { x: money(b.credit), cur }));
    parts.push(lines.join("\n"));
  }
  return parts.join("\n\n") + site(a.lang, a.role === "PARENT" ? `/parent/${kids[0]?.id ?? ""}?tab=payments` : "/payments");
}
async function news(a: Actor, now: Date): Promise<string> {
  // announcements are addressed to students; a parent reads those of the first linked child's groups
  const kids = await studentsOf(a);
  const list = kids[0] ? (await studentAnnouncements({ id: kids[0].id, role: "STUDENT" } as never, now, 4)) : [];
  return [bt("newsTitle", a.lang), ...(list.length ? list.map((n) => `${n.pinned ? "📌" : "•"} ${n.title}`) : [bt("none", a.lang)])].join("\n") + site(a.lang, a.role === "PARENT" ? "/parent" : "/announcements");
}
async function kidsList(a: Actor): Promise<string> {
  const kids = await db.parentStudent.findMany({ where: { parentId: a.id, status: "ACTIVE", student: { role: "STUDENT", status: "ACTIVE" } }, select: { student: { select: { id: true, fullName: true, enrollments: { where: { status: "ACTIVE" }, select: { group: { select: { name: true } } } } } } } });
  return [bt("kidsTitle", a.lang), ...(kids.length ? kids.map((k) => `• ${k.student.fullName}${k.student.enrollments.length ? ` — ${k.student.enrollments.map((e) => e.group.name).join(", ")}` : ""}`) : [bt("noKids", a.lang)])].join("\n") + site(a.lang, "/parent");
}

// ---- teacher
async function teacherToday(a: Actor, now: Date): Promise<string> {
  const wd = new Date(`${localDateKey(now)}T00:00:00Z`).getUTCDay();
  const rows = await db.groupSchedule.findMany({ where: { weekday: wd, group: { teacherId: a.id, status: "ACTIVE" } }, select: { startTime: true, endTime: true, group: { select: { name: true, room: true, _count: { select: { enrollments: { where: { status: "ACTIVE" } } } } } } }, orderBy: { startTime: "asc" } });
  return [bt("todayTitle", a.lang), ...(rows.length ? rows.map((r) => `• ${r.startTime}–${r.endTime} · ${r.group.name}${r.group.room ? ` · ${bt("room", a.lang)} ${r.group.room}` : ""} · ${bt("studentsN", a.lang, { n: r.group._count.enrollments })}`) : [bt("noLessonsToday", a.lang)])].join("\n") + site(a.lang, "/attendance");
}
async function teacherGroups(a: Actor): Promise<string> {
  const g = await db.group.findMany({ where: { teacherId: a.id, status: "ACTIVE" }, select: { name: true, level: true, _count: { select: { enrollments: { where: { status: "ACTIVE" } } } } }, orderBy: { name: "asc" } });
  return [bt("groupsTitle", a.lang), ...(g.length ? g.map((x) => `• ${x.name}${x.level ? ` (${x.level})` : ""} — ${bt("studentsN", a.lang, { n: x._count.enrollments })}`) : [bt("none", a.lang)])].join("\n") + site(a.lang, "/admin/groups");
}
async function teacherUngraded(a: Actor): Promise<string> {
  const rows = await db.assignment.findMany({ where: { group: { teacherId: a.id }, status: { in: ["PUBLISHED", "CLOSED"] } }, select: { title: true, group: { select: { name: true } }, _count: { select: { submissions: { where: { status: { in: ["SUBMITTED", "LATE"] } } } } } }, take: 60 });
  const open = rows.filter((r) => r._count.submissions > 0).sort((x, y) => y._count.submissions - x._count.submissions).slice(0, 8);
  return [bt("ungradedTitle", a.lang), ...(open.length ? open.map((r) => `• ${r.title} · ${r.group.name} — ${bt("ungradedLine", a.lang, { n: r._count.submissions })}`) : [bt("ungradedNone", a.lang)])].join("\n") + site(a.lang, "/admin/homework");
}

// ---- admin
async function adminToday(a: Actor, now: Date): Promise<string> {
  const key = localDateKey(now), wd = new Date(`${key}T00:00:00Z`).getUTCDay();
  const dayStart = new Date(`${key}T00:00:00+05:00`), dayEnd = new Date(dayStart.getTime() + 86_400_000), week = new Date(now.getTime() - 7 * 86_400_000);
  const [lessons, paid, pending, fresh, noGroup, debt] = await Promise.all([
    db.groupSchedule.count({ where: { weekday: wd, group: { status: "ACTIVE" } } }),
    db.payment.aggregate({ where: { status: "ACTIVE", paidAt: { gte: dayStart, lt: dayEnd } }, _sum: { amount: true }, _count: { _all: true } }),
    pendingReceiptCount(),
    db.user.count({ where: { role: "STUDENT", createdAt: { gte: week } } }),
    db.user.count({ where: { role: "STUDENT", status: "ACTIVE", enrollments: { none: { status: "ACTIVE" } } } }),
    getDebtors({}, now, { bucket: "overdue" }),
  ]);
  const cur = bt("som", a.lang);
  return [
    bt("adminToday", a.lang), bt("adLessons", a.lang, { n: lessons }), bt("adPaid", a.lang, { x: money(paid._sum.amount ?? 0), cur, n: paid._count._all }), bt("adReceipts", a.lang, { n: pending }),
    bt("adNew", a.lang, { n: fresh }), bt("adNoGroup", a.lang, { n: noGroup }), bt("adDebt", a.lang, { x: money(debt.totals.totalDebt), cur, n: debt.totals.debtors }),
  ].join("\n") + site(a.lang, "/admin");
}
async function adminDebtors(a: Actor, now: Date): Promise<string> {
  const d = await getDebtors({}, now, { bucket: "overdue" });
  const cur = bt("som", a.lang);
  return [bt("debtorsTitle", a.lang), ...(d.rows.length ? d.rows.slice(0, 10).map((r) => `• ${r.fullName} — ${money(r.amount)} ${cur} (${r.daysLate} d)`) : [bt("debtorsNone", a.lang)])].join("\n") + site(a.lang, "/admin/debtors");
}
async function adminNew(a: Actor, now: Date): Promise<string> {
  const rows = await db.user.findMany({ where: { role: "STUDENT", createdAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } }, orderBy: { createdAt: "desc" }, take: 12, select: { fullName: true, createdAt: true, enrollments: { where: { status: "ACTIVE" }, select: { group: { select: { name: true } } } } } });
  return [bt("newTitle", a.lang), ...(rows.length ? rows.map((r) => `• ${r.fullName} — ${r.enrollments.map((e) => e.group.name).join(", ") || bt("noGroup", a.lang)} (${dm(new Date(r.createdAt.getTime() + 5 * 3600_000))})`) : [bt("newNone", a.lang)])].join("\n") + site(a.lang, "/admin/students?nogroup=1");
}

/**
 * Runs a view button. Returns the text, or null for the keys that start a conversation (receipt, receipts queue, settings, language, password),
 * which the bot handles itself. A key the person's ROLE does not have is refused here as well (defence in depth next to the menu).
 */
export async function menuView(a: Actor, key: MenuKey, now: Date): Promise<string | null> {
  if (!allowedKeys(a.role).has(key)) return null;
  const mine = ["m_schedule", "m_homework", "m_grades", "m_attendance", "m_pay"].includes(key) || key.startsWith("p_");
  const kids = mine && key !== "p_kids" ? await studentsOf(a) : [];
  if (mine && key !== "p_kids" && kids.length === 0) return bt("noKids", a.lang);
  switch (key) {
    case "m_schedule": return schedule(a, kids);
    case "m_homework": case "p_homework": return homework(a, kids, now);
    case "m_grades": case "p_grades": return grades(a, kids, now);
    case "m_attendance": case "p_attendance": return attendance(a, kids, now);
    case "m_pay": case "p_pay": return pay(a, kids, now);
    case "m_news": return news(a, now);
    case "p_kids": return kidsList(a);
    case "t_today": return teacherToday(a, now);
    case "t_groups": return teacherGroups(a);
    case "t_ungraded": return teacherUngraded(a);
    case "t_qr": return `${bt("qrText", a.lang)}${process.env.APP_URL ? `\n${(process.env.APP_URL ?? "").replace(/\/$/, "")}/${a.lang}/qr-display` : ""}`;
    case "a_today": return adminToday(a, now);
    case "a_debtors": return adminDebtors(a, now);
    case "a_new": return adminNew(a, now);
    default: return null;
  }
}
