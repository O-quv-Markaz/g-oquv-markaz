import "server-only";
import { Prisma } from "@prisma/client";
import { audit } from "./audit";
import { activeGroupIds, assignableGroups, courseWhere, materialWhere } from "./content-access";
import { db } from "./db";
import {
  HW_LIMITS, canChangeStatus, canResubmit, cleanLink, cleanText, compareForStudent, fmtDue, hasContent, judgeSubmit, parseHwKey, queueState, statusForSubmit, studentProgress, studentStatus,
  submitRate, validateScore, type QueueState, type StudentStatus,
} from "./homework-core";
import { kindOfExt, mimeOfExt, sanitizeFileName } from "./learn-core";
import { notify, notifyMany } from "./notifications";
import { activeChildIds } from "./parent-db";
import { notifyParentsOf } from "./parent-notify";
import { can } from "./permissions";
import { addDaysToKey, localDateKey, localToUtc, weekdayOfKey } from "./schedule";
import { normalizeSearch } from "./search";
import type { CurrentUser } from "./session";
import { storage } from "./storage";
import { awardXp } from "./xp";
import { homeworkXp } from "./xp-core";

type U = Pick<CurrentUser, "id" | "role"> & { status?: string };
export type HwCode =
  | "forbidden" | "notFound" | "invalid" | "notPublished" | "closed" | "pastDeadline" | "graded" | "empty" | "tooManyFiles" | "badFile" | "badLink"
  | "scoreInvalid" | "scoreTooHigh" | "feedbackRequired" | "notSubmitted" | "returned" | "badStatus" | "hasSubmissions" | "groupLocked" | "scoreBelowGraded";
export type HwErr = { ok: false; code: HwCode };
const no = (code: HwCode): HwErr => ({ ok: false, code });

/** Everything an assignment's access decision needs, loaded from the database (never from the client). */
async function groupFacts(groupId: string) {
  const g = await db.group.findUnique({ where: { id: groupId }, select: { id: true, name: true, teacherId: true, status: true } });
  if (!g) return null;
  const members = await db.enrollment.findMany({ where: { groupId, status: "ACTIVE", student: { role: "STUDENT", status: "ACTIVE" } }, select: { studentId: true } });
  return { ...g, memberIds: members.map((m) => m.studentId) };
}
const isPublishedOrClosed = (status: string) => status === "PUBLISHED" || status === "CLOSED";

// ================================================================ files
export interface FileInput { key: string; name: string }
/** Validates uploaded keys: they must be the caller's own `h/<their id>/…` upload, really exist in storage, and be unused anywhere. */
async function checkFiles(ownerId: string, files: FileInput[]): Promise<{ ok: true; rows: { storageKey: string; originalName: string; mimeType: string; kind: string; size: number }[] } | HwErr> {
  const seen = new Set<string>();
  const rows: { storageKey: string; originalName: string; mimeType: string; kind: string; size: number }[] = [];
  for (const f of files) {
    const p = parseHwKey(f.key);
    if (!p || p.ownerId !== ownerId || seen.has(f.key)) return no("badFile");
    seen.add(f.key);
    const kind = kindOfExt(p.ext), mime = mimeOfExt(p.ext), size = await storage.size(f.key);
    if (!kind || !mime || size === null || size <= 0) return no("badFile");
    rows.push({ storageKey: f.key, originalName: sanitizeFileName(f.name).slice(0, HW_LIMITS.fileName), mimeType: mime, kind, size });
  }
  if (rows.length) {
    const [a, s] = await Promise.all([
      db.assignmentAttachment.count({ where: { storageKey: { in: rows.map((r) => r.storageKey) } } }),
      db.submissionAttachment.count({ where: { storageKey: { in: rows.map((r) => r.storageKey) } } }),
    ]);
    if (a + s > 0) return no("badFile"); // a key can be attached only once
  }
  return { ok: true, rows };
}

// ================================================================ staff: authoring
export interface AssignmentInput {
  title: string; description: string; groupId: string; courseId: string | null; lessonId: string | null; materialId: string | null;
  dueAt: Date | null; maxScore: number; allowLate: boolean;
  /** ids of existing attachments to keep (edit); everything else is removed */
  keepAttachmentIds: string[]; newFiles: FileInput[];
}

/** Optional links must be things this person may use: a PUBLISHED or own material, a lesson of a course they may see. A lesson implies its course. */
async function resolveLinks(user: U, i: Pick<AssignmentInput, "courseId" | "lessonId" | "materialId">): Promise<{ ok: true; courseId: string | null; lessonId: string | null; materialId: string | null } | HwErr> {
  let courseId = i.courseId, lessonId = i.lessonId;
  const cw = await courseWhere(user);
  if (lessonId) {
    const l = await db.lesson.findFirst({ where: { id: lessonId, unit: { course: cw } }, select: { unit: { select: { courseId: true } } } });
    if (!l) return no("invalid");
    courseId = l.unit.courseId;
  } else if (courseId) {
    if (!(await db.course.findFirst({ where: { id: courseId, ...cw }, select: { id: true } }))) return no("invalid");
  }
  if (i.materialId && !(await db.material.findFirst({ where: { id: i.materialId, ...(await materialWhere(user)) }, select: { id: true } }))) return no("invalid");
  return { ok: true, courseId, lessonId, materialId: i.materialId };
}

function cleanInput(i: AssignmentInput) {
  const title = cleanText(i.title, HW_LIMITS.title), description = cleanText(i.description, HW_LIMITS.description);
  const maxScore = Number.isInteger(i.maxScore) && i.maxScore >= 1 && i.maxScore <= HW_LIMITS.maxScore ? i.maxScore : null;
  return title && maxScore !== null ? { title, description, maxScore } : null;
}

export async function createAssignment(user: U, input: AssignmentInput): Promise<{ ok: true; id: string } | HwErr> {
  if (!can(user, "homework:create")) return no("forbidden");
  const c = cleanInput(input);
  if (!c) return no("invalid");
  const g = await groupFacts(input.groupId);
  if (!g || g.status === "ARCHIVED") return no("invalid");
  if (!can(user, "homework:assign", { targetTeacherIds: [g.teacherId] })) return no("forbidden");
  const links = await resolveLinks(user, input);
  if (!links.ok) return links;
  if (input.newFiles.length > HW_LIMITS.filesPerAssignment) return no("tooManyFiles");
  const files = await checkFiles(user.id, input.newFiles);
  if (!files.ok) return files;
  const a = await db.$transaction(async (tx) => {
    const row = await tx.assignment.create({
      data: {
        title: c.title, description: c.description, groupId: g.id, createdById: user.id, courseId: links.courseId, lessonId: links.lessonId, materialId: links.materialId,
        dueAt: input.dueAt, maxScore: c.maxScore, allowLate: input.allowLate, searchText: normalizeSearch(`${c.title} ${c.description}`).slice(0, 2000),
        attachments: { create: files.rows },
      },
    });
    await audit({ actorId: user.id, action: "homework.create", entityType: "Assignment", entityId: row.id, metadata: { groupId: g.id, title: c.title, maxScore: c.maxScore } }, tx);
    return row;
  });
  return { ok: true, id: a.id };
}

export async function updateAssignment(user: U, id: string, input: AssignmentInput): Promise<{ ok: true } | HwErr> {
  const cur = await db.assignment.findUnique({ where: { id }, include: { group: { select: { teacherId: true } }, attachments: true, _count: { select: { submissions: true } } } });
  if (!cur || !can(user, "homework:manage", { teacherId: cur.group.teacherId })) return no("notFound");
  const c = cleanInput(input);
  if (!c) return no("invalid");
  if (input.groupId !== cur.groupId) {
    // moving an assignment to another group is only possible while nobody has seen or sent it
    if (cur.status !== "DRAFT" || cur._count.submissions > 0) return no("groupLocked");
    const g = await groupFacts(input.groupId);
    if (!g || g.status === "ARCHIVED") return no("invalid");
    if (!can(user, "homework:assign", { targetTeacherIds: [g.teacherId] })) return no("forbidden");
  }
  if (cur._count.submissions > 0 && c.maxScore !== cur.maxScore) {
    const top = await db.submission.aggregate({ where: { assignmentId: id, score: { not: null } }, _max: { score: true } });
    if ((top._max.score ?? 0) > c.maxScore) return no("scoreBelowGraded"); // a grade already given may not exceed the new maximum
  }
  const links = await resolveLinks(user, input);
  if (!links.ok) return links;
  const keep = cur.attachments.filter((a) => input.keepAttachmentIds.includes(a.id));
  if (keep.length + input.newFiles.length > HW_LIMITS.filesPerAssignment) return no("tooManyFiles");
  const files = await checkFiles(user.id, input.newFiles);
  if (!files.ok) return files;
  const drop = cur.attachments.filter((a) => !input.keepAttachmentIds.includes(a.id));
  await db.$transaction(async (tx) => {
    await tx.assignment.update({
      where: { id },
      data: {
        title: c.title, description: c.description, groupId: input.groupId, courseId: links.courseId, lessonId: links.lessonId, materialId: links.materialId,
        dueAt: input.dueAt, maxScore: c.maxScore, allowLate: input.allowLate, searchText: normalizeSearch(`${c.title} ${c.description}`).slice(0, 2000),
      },
    });
    if (drop.length) await tx.assignmentAttachment.deleteMany({ where: { id: { in: drop.map((d) => d.id) } } });
    if (files.rows.length) await tx.assignmentAttachment.createMany({ data: files.rows.map((r) => ({ ...r, assignmentId: id })) });
    const changed = [c.title !== cur.title && "title", c.description !== cur.description && "description", input.groupId !== cur.groupId && "group", (input.dueAt?.getTime() ?? null) !== (cur.dueAt?.getTime() ?? null) && "dueAt", c.maxScore !== cur.maxScore && "maxScore", input.allowLate !== cur.allowLate && "allowLate", (drop.length || files.rows.length) && "files"].filter(Boolean);
    await audit({ actorId: user.id, action: "homework.update", entityType: "Assignment", entityId: id, metadata: { changed, ...(c.maxScore !== cur.maxScore ? { maxScore: { from: cur.maxScore, to: c.maxScore } } : {}) } }, tx);
  });
  for (const d of drop) await storage.delete(d.storageKey);
  return { ok: true };
}

/** DRAFT -> PUBLISHED (first time: the group's students are notified), PUBLISHED <-> CLOSED, PUBLISHED -> DRAFT only while nothing was submitted. */
export async function setAssignmentStatus(user: U, id: string, to: string, now: Date): Promise<{ ok: true } | HwErr> {
  const cur = await db.assignment.findUnique({ where: { id }, include: { group: { select: { teacherId: true, name: true, status: true } }, _count: { select: { submissions: true } } } });
  if (!cur || !can(user, "homework:manage", { teacherId: cur.group.teacherId })) return no("notFound");
  if (!canChangeStatus(cur.status, to, cur._count.submissions)) return no(cur.status === "PUBLISHED" && to === "DRAFT" ? "hasSubmissions" : "badStatus");
  if (to === "PUBLISHED" && cur.group.status === "ARCHIVED") return no("invalid");
  const first = to === "PUBLISHED" && !cur.publishedAt;
  await db.$transaction(async (tx) => {
    await tx.assignment.update({ where: { id }, data: { status: to, ...(first ? { publishedAt: now } : {}), ...(to === "CLOSED" ? { closedAt: now } : { closedAt: null }) } });
    const action = to === "PUBLISHED" ? (cur.status === "CLOSED" ? "homework.reopen" : "homework.publish") : to === "CLOSED" ? "homework.close" : "homework.unpublish";
    await audit({ actorId: user.id, action, entityType: "Assignment", entityId: id, metadata: { from: cur.status, to } }, tx);
  });
  if (first) {
    const f = await groupFacts(cur.groupId);
    if (f?.memberIds.length) await notifyMany(f.memberIds, "HOMEWORK_ASSIGNED", { id, title: cur.title, group: cur.group.name, due: fmtDue(cur.dueAt) }).catch(() => undefined); // in-app + Telegram copy, one batch
  }
  return { ok: true };
}

/** Only an unpublished draft nobody has touched can be deleted (a published one is closed instead, so students never lose their work). */
export async function deleteAssignment(user: U, id: string): Promise<{ ok: true } | HwErr> {
  const cur = await db.assignment.findUnique({ where: { id }, include: { group: { select: { teacherId: true } }, attachments: true, _count: { select: { submissions: true } } } });
  if (!cur || !can(user, "homework:manage", { teacherId: cur.group.teacherId })) return no("notFound");
  if (cur.status !== "DRAFT" || cur._count.submissions > 0) return no("badStatus");
  await db.$transaction(async (tx) => {
    await tx.assignment.delete({ where: { id } });
    await audit({ actorId: user.id, action: "homework.delete", entityType: "Assignment", entityId: id, metadata: { title: cur.title, groupId: cur.groupId } }, tx);
  });
  for (const a of cur.attachments) await storage.delete(a.storageKey);
  return { ok: true };
}

// ================================================================ staff: lists, queue, stats
const staffScope = (user: U): Prisma.AssignmentWhereInput => (user.role === "ADMIN" ? {} : { group: { teacherId: user.id } });

export interface StaffRow {
  id: string; title: string; status: string; groupId: string; groupName: string; teacherId: string | null; teacherName: string | null; dueAt: Date | null; maxScore: number;
  students: number; submitted: number; toReview: number; graded: number; publishedAt: Date | null;
}
export async function staffAssignments(user: U, f: { q?: string; status?: string; groupId?: string; teacherId?: string }): Promise<StaffRow[]> {
  if (!can(user, "homework:create")) return [];
  const where: Prisma.AssignmentWhereInput = {
    AND: [
      staffScope(user),
      f.status ? { status: f.status } : {},
      f.groupId ? { groupId: f.groupId } : {},
      f.teacherId && user.role === "ADMIN" ? { group: { teacherId: f.teacherId } } : {},
      f.q?.trim() ? { searchText: { contains: normalizeSearch(f.q) } } : {},
    ],
  };
  const rows = await db.assignment.findMany({ where, orderBy: [{ updatedAt: "desc" }], take: 300, select: { id: true, title: true, status: true, groupId: true, dueAt: true, maxScore: true, publishedAt: true, group: { select: { name: true, teacherId: true, teacher: { select: { fullName: true } } } } } });
  return withCounts(rows);
}
async function withCounts(rows: { id: string; title: string; status: string; groupId: string; dueAt: Date | null; maxScore: number; publishedAt: Date | null; group: { name: string; teacherId: string | null; teacher: { fullName: string } | null } }[]): Promise<StaffRow[]> {
  if (!rows.length) return [];
  const groupIds = [...new Set(rows.map((r) => r.groupId))];
  const [members, subs] = await Promise.all([
    db.enrollment.groupBy({ by: ["groupId"], where: { groupId: { in: groupIds }, status: "ACTIVE", student: { role: "STUDENT", status: "ACTIVE" } }, _count: { _all: true } }),
    db.submission.groupBy({ by: ["assignmentId", "status"], where: { assignmentId: { in: rows.map((r) => r.id) } }, _count: { _all: true } }),
  ]);
  const m = new Map(members.map((x) => [x.groupId, x._count._all]));
  return rows.map((r) => {
    const mine = subs.filter((s) => s.assignmentId === r.id);
    const n = (st: string[]) => mine.filter((s) => st.includes(s.status)).reduce((t, s) => t + s._count._all, 0);
    return { id: r.id, title: r.title, status: r.status, groupId: r.groupId, groupName: r.group.name, teacherId: r.group.teacherId, teacherName: r.group.teacher?.fullName ?? null, dueAt: r.dueAt, maxScore: r.maxScore, students: m.get(r.groupId) ?? 0, submitted: n(["SUBMITTED", "LATE", "GRADED", "RETURNED"]), toReview: n(["SUBMITTED", "LATE"]), graded: n(["GRADED"]), publishedAt: r.publishedAt };
  });
}

/** Start of the Tashkent calendar week (Monday 00:00) containing `now`. */
export function weekStart(now: Date): Date {
  const key = localDateKey(now);
  const back = (weekdayOfKey(key) + 6) % 7;
  return localToUtc(addDaysToKey(key, -back), "00:00");
}
export interface HwStats { weekAssigned: number; weekSubmitRate: number | null; toReview: number; activeAssignments: number }
/** Admin: the whole center; teacher: own groups. "This week" = published since Monday (Tashkent). */
export async function homeworkStats(user: U, now: Date): Promise<HwStats> {
  const scope = staffScope(user);
  const from = weekStart(now);
  const [week, toReview, active] = await Promise.all([
    db.assignment.findMany({ where: { AND: [scope, { status: { in: ["PUBLISHED", "CLOSED"] }, publishedAt: { gte: from } }] }, select: { id: true, groupId: true } }),
    db.submission.count({ where: { status: { in: ["SUBMITTED", "LATE"] }, assignment: scope } }),
    db.assignment.count({ where: { AND: [scope, { status: "PUBLISHED" }] } }),
  ]);
  let expected = 0, sent = 0;
  if (week.length) {
    const members = await db.enrollment.groupBy({ by: ["groupId"], where: { groupId: { in: [...new Set(week.map((w) => w.groupId))] }, status: "ACTIVE", student: { role: "STUDENT", status: "ACTIVE" } }, _count: { _all: true } });
    const m = new Map(members.map((x) => [x.groupId, x._count._all]));
    for (const w of week) expected += m.get(w.groupId) ?? 0;
    sent = await db.submission.count({ where: { assignmentId: { in: week.map((w) => w.id) } } });
  }
  return { weekAssigned: week.length, weekSubmitRate: submitRate(sent, expected), toReview, activeAssignments: active };
}

export interface QueueRow { studentId: string; name: string; state: QueueState; status: string | null; isLate: boolean; submittedAt: Date | null; score: number | null; revisionNo: number; overdue: boolean }
const QUEUE_ORDER: Record<QueueState, number> = { TO_REVIEW: 0, RETURNED: 1, MISSING: 2, GRADED: 3 };
export async function assignmentForStaff(user: U, id: string, now: Date) {
  const a = await db.assignment.findUnique({
    where: { id },
    include: { group: { select: { id: true, name: true, teacherId: true, teacher: { select: { fullName: true } } } }, attachments: { orderBy: { createdAt: "asc" } }, course: { select: { id: true, title: true } }, lesson: { select: { id: true, title: true } }, material: { select: { id: true, title: true } } },
  });
  if (!a || !can(user, "homework:read", { teacherId: a.group.teacherId })) return null;
  const [members, subs] = await Promise.all([
    db.enrollment.findMany({ where: { groupId: a.groupId, status: "ACTIVE", student: { role: "STUDENT", status: "ACTIVE" } }, select: { student: { select: { id: true, fullName: true } } } }),
    db.submission.findMany({ where: { assignmentId: id }, include: { student: { select: { id: true, fullName: true } } } }),
  ]);
  const byStudent = new Map(subs.map((s) => [s.studentId, s]));
  const people = new Map<string, string>(members.map((m) => [m.student.id, m.student.fullName]));
  for (const s of subs) if (!people.has(s.studentId)) people.set(s.studentId, s.student.fullName); // someone who sent work and later left the group stays in the list
  const overdueNow = !!a.dueAt && now.getTime() > a.dueAt.getTime();
  const queue: QueueRow[] = [...people].map(([studentId, name]) => {
    const s = byStudent.get(studentId) ?? null;
    return { studentId, name, state: queueState(s), status: s?.status ?? null, isLate: s?.isLate ?? false, submittedAt: s?.submittedAt ?? null, score: s?.score ?? null, revisionNo: s?.revisionNo ?? 0, overdue: !s && overdueNow };
  }).sort((x, y) => QUEUE_ORDER[x.state] - QUEUE_ORDER[y.state] || (x.state === "TO_REVIEW" ? (x.submittedAt?.getTime() ?? 0) - (y.submittedAt?.getTime() ?? 0) : x.name.localeCompare(y.name)));
  return { assignment: a, queue, counts: { students: people.size, submitted: subs.length, toReview: queue.filter((q) => q.state === "TO_REVIEW").length, graded: queue.filter((q) => q.state === "GRADED").length } };
}

export async function submissionForReview(user: U, assignmentId: string, studentId: string) {
  const a = await db.assignment.findUnique({ where: { id: assignmentId }, select: { id: true, title: true, maxScore: true, dueAt: true, status: true, groupId: true, group: { select: { teacherId: true, name: true } } } });
  if (!a || !can(user, "homework:review", { teacherId: a.group.teacherId })) return null;
  const student = await db.user.findFirst({ where: { id: studentId, role: "STUDENT" }, select: { id: true, fullName: true } });
  if (!student) return null;
  const sub = await db.submission.findUnique({ where: { assignmentId_studentId: { assignmentId, studentId } }, include: { attachments: { orderBy: { createdAt: "asc" } }, revisions: { orderBy: { revisionNo: "desc" } }, gradedBy: { select: { fullName: true } } } });
  // the next student whose work waits for review (oldest first), for the "next" button
  const next = await db.submission.findFirst({ where: { assignmentId, status: { in: ["SUBMITTED", "LATE"] }, studentId: { not: studentId } }, orderBy: { submittedAt: "asc" }, select: { studentId: true } });
  return { assignment: a, student, submission: sub, nextStudentId: next?.studentId ?? null };
}

// ================================================================ staff: grading
/** The same news for the child's parents (in-app and their own Telegram). A failure here never blocks the teacher. */
async function tellParents(studentId: string, type: "CHILD_HOMEWORK_GRADED" | "CHILD_HOMEWORK_RETURNED", payload: Record<string, string | number>, key: string, now: Date) {
  try {
    const st = await db.user.findUnique({ where: { id: studentId }, select: { fullName: true } });
    await notifyParentsOf(studentId, type, { ...payload, student: st?.fullName ?? "" }, key, { now });
  } catch { /* parents are told on a best-effort basis */ }
}
export async function gradeSubmission(user: U, assignmentId: string, studentId: string, input: { score: unknown; feedback: unknown }, now: Date): Promise<{ ok: true; xp: number; regraded: boolean } | HwErr> {
  const a = await db.assignment.findUnique({ where: { id: assignmentId }, select: { id: true, title: true, maxScore: true, group: { select: { teacherId: true } } } });
  if (!a || !can(user, "homework:review", { teacherId: a.group.teacherId })) return no("notFound");
  const v = validateScore(input.score, a.maxScore); // the maximum is enforced here, on the server
  if (!v.ok) return no(v.code);
  const feedback = cleanText(input.feedback, HW_LIMITS.feedback);
  const sub = await db.submission.findUnique({ where: { assignmentId_studentId: { assignmentId, studentId } } });
  if (!sub) return no("notSubmitted");
  if (sub.status === "RETURNED") return no("returned"); // waiting for the student's new version
  const regraded = sub.status === "GRADED";
  await db.$transaction(async (tx) => {
    await tx.submission.update({ where: { id: sub.id }, data: { score: v.score, feedback, status: "GRADED", gradedAt: now, gradedById: user.id } });
    await audit({ actorId: user.id, action: regraded ? "homework.regrade" : "homework.grade", entityType: "Submission", entityId: sub.id, metadata: { assignmentId, studentId, score: v.score, maxScore: a.maxScore, ...(regraded ? { previousScore: sub.score, feedbackChanged: feedback !== sub.feedback } : {}) } }, tx);
  });
  if (!regraded || sub.score !== v.score || feedback !== sub.feedback) await notify(studentId, "HOMEWORK_GRADED", { id: assignmentId, title: a.title, score: v.score, max: a.maxScore, feedback: feedback ? 1 : 0 }).catch(() => undefined);
  if (!regraded || sub.score !== v.score || feedback !== sub.feedback) await tellParents(studentId, "CHILD_HOMEWORK_GRADED", { id: assignmentId, title: a.title, score: v.score, max: a.maxScore, feedback: feedback ? 1 : 0 }, `hwg:${sub.id}:${sub.revisionNo}:${v.score}`, now);
  // XP: once per assignment (the dedupe key), and only for work that was sent on time
  let xp = 0;
  if (!sub.isLate) xp = (await awardXp(studentId, "HOMEWORK", homeworkXp(v.score, a.maxScore), "Assignment", assignmentId, now)).awarded;
  return { ok: true, xp, regraded };
}

/** "Do it again": the student gets the work back with the teacher's note (required) and may send a new version. */
export async function returnSubmission(user: U, assignmentId: string, studentId: string, feedbackRaw: unknown, now: Date): Promise<{ ok: true } | HwErr> {
  const a = await db.assignment.findUnique({ where: { id: assignmentId }, select: { id: true, title: true, status: true, group: { select: { teacherId: true } } } });
  if (!a || !can(user, "homework:review", { teacherId: a.group.teacherId })) return no("notFound");
  const feedback = cleanText(feedbackRaw, HW_LIMITS.feedback);
  if (!feedback) return no("feedbackRequired");
  if (a.status !== "PUBLISHED") return no("closed"); // a closed assignment accepts nothing: reopen it first
  const sub = await db.submission.findUnique({ where: { assignmentId_studentId: { assignmentId, studentId } } });
  if (!sub) return no("notSubmitted");
  if (sub.status === "RETURNED") return no("returned");
  await db.$transaction(async (tx) => {
    await tx.submission.update({ where: { id: sub.id }, data: { status: "RETURNED", feedback, returnedAt: now, score: null, gradedAt: null, gradedById: null } });
    await audit({ actorId: user.id, action: "homework.return", entityType: "Submission", entityId: sub.id, metadata: { assignmentId, studentId, previousStatus: sub.status, ...(sub.score !== null ? { previousScore: sub.score } : {}) } }, tx);
  });
  await notify(studentId, "HOMEWORK_RETURNED", { id: assignmentId, title: a.title }).catch(() => undefined);
  await tellParents(studentId, "CHILD_HOMEWORK_RETURNED", { id: assignmentId, title: a.title }, `hwr:${sub.id}:${sub.revisionNo}`, now);
  return { ok: true };
}

// ================================================================ student
export interface StudentRow { id: string; title: string; groupName: string; dueAt: Date | null; maxScore: number; status: StudentStatus; score: number | null; isLate: boolean; publishedAt: Date | null; submittedAt: Date | null; files: number }
export async function studentAssignments(user: U, now: Date): Promise<StudentRow[]> {
  if (user.role !== "STUDENT") return [];
  const groups = await activeGroupIds(user.id);
  if (!groups.length) return [];
  const rows = await db.assignment.findMany({
    where: { groupId: { in: groups }, status: { in: ["PUBLISHED", "CLOSED"] } },
    select: { id: true, title: true, status: true, dueAt: true, maxScore: true, publishedAt: true, group: { select: { name: true } }, _count: { select: { attachments: true } }, submissions: { where: { studentId: user.id }, select: { status: true, score: true, isLate: true, submittedAt: true } } },
  });
  return rows.map((r) => {
    const s = r.submissions[0] ?? null;
    return { id: r.id, title: r.title, groupName: r.group.name, dueAt: r.dueAt, maxScore: r.maxScore, status: studentStatus(r, s, now), score: s?.status === "GRADED" ? s.score : null, isLate: s?.isLate ?? false, publishedAt: r.publishedAt, submittedAt: s?.submittedAt ?? null, files: r._count.attachments };
  }).sort(compareForStudent);
}

export async function studentAssignment(user: U, id: string, now: Date) {
  if (user.role !== "STUDENT") return null;
  const a = await db.assignment.findUnique({
    where: { id },
    include: { group: { select: { id: true, name: true, teacher: { select: { fullName: true } } } }, attachments: { orderBy: { createdAt: "asc" } }, course: { select: { id: true, title: true } }, lesson: { select: { id: true, title: true } }, material: { select: { id: true, title: true } } },
  });
  if (!a) return null;
  const f = await groupFacts(a.groupId);
  if (!f || !can(user, "homework:read", { memberIds: f.memberIds, published: isPublishedOrClosed(a.status) })) return null; // not their group (or a draft): same answer as "missing"
  const sub = await db.submission.findUnique({ where: { assignmentId_studentId: { assignmentId: id, studentId: user.id } }, include: { attachments: { where: { removedAt: null }, orderBy: { createdAt: "asc" } } } });
  const verdict = judgeSubmit(a, now);
  const canSend = verdict.ok && canResubmit(sub?.status);
  // linked content is shown only when this student may open it (published and visible to them); otherwise the link is simply hidden
  const [lesson, material] = await Promise.all([
    a.lessonId ? db.lesson.findFirst({ where: { id: a.lessonId, status: "PUBLISHED", unit: { course: await courseWhere(user) } }, select: { id: true, title: true, unit: { select: { courseId: true } } } }) : null,
    a.materialId ? db.material.findFirst({ where: { id: a.materialId, ...(await materialWhere(user)) }, select: { id: true, title: true } }) : null,
  ]);
  return { assignment: a, submission: sub, status: studentStatus(a, sub, now), canSend, blocked: !verdict.ok ? verdict.code : sub && !canResubmit(sub.status) ? ("graded" as const) : null, wouldBeLate: verdict.ok && verdict.isLate, lesson, material };
}

export interface SubmitInput { text: unknown; link: unknown; keepFileIds: string[]; newFiles: FileInput[] }
/** Send or resend work. Allowed until it is graded; the previous text, link and files stay in the history. */
export async function submitWork(user: U, assignmentId: string, input: SubmitInput, now: Date): Promise<{ ok: true; isLate: boolean; revisionNo: number } | HwErr> {
  if (user.role !== "STUDENT") return no("forbidden");
  const a = await db.assignment.findUnique({ where: { id: assignmentId }, select: { id: true, title: true, status: true, dueAt: true, allowLate: true, groupId: true } });
  if (!a) return no("notFound");
  const f = await groupFacts(a.groupId);
  if (!f || !can(user, "homework:submit", { memberIds: f.memberIds, published: isPublishedOrClosed(a.status) })) return no("notFound");
  const verdict = judgeSubmit(a, now);
  if (!verdict.ok) return no(verdict.code);
  const text = cleanText(input.text, HW_LIMITS.text), link = cleanLink(input.link);
  if (!link.ok) return no("badLink");
  if (input.newFiles.length > HW_LIMITS.filesPerSubmission) return no("tooManyFiles");
  const newFiles = await checkFiles(user.id, input.newFiles);
  if (!newFiles.ok) return newFiles;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        const cur = await tx.submission.findUnique({ where: { assignmentId_studentId: { assignmentId, studentId: user.id } }, include: { attachments: { where: { removedAt: null } } } });
        if (cur && !canResubmit(cur.status)) return no("graded"); // graded work is final until the teacher returns it
        const kept = (cur?.attachments ?? []).filter((x) => input.keepFileIds.includes(x.id));
        const dropped = (cur?.attachments ?? []).filter((x) => !input.keepFileIds.includes(x.id));
        if (kept.length + newFiles.rows.length > HW_LIMITS.filesPerSubmission) return no("tooManyFiles");
        if (!hasContent(text, link.url, kept.length + newFiles.rows.length)) return no("empty");
        const revisionNo = (cur?.revisionNo ?? 0) + 1;
        const data = { textAnswer: text, linkUrl: link.url, status: statusForSubmit(verdict.isLate), isLate: verdict.isLate, revisionNo, submittedAt: now, score: null, gradedAt: null, gradedById: null };
        const sub = cur
          ? await tx.submission.update({ where: { id: cur.id }, data })
          : await tx.submission.create({ data: { ...data, assignmentId, studentId: user.id, firstSubmittedAt: now } });
        if (dropped.length) await tx.submissionAttachment.updateMany({ where: { id: { in: dropped.map((d) => d.id) } }, data: { removedAt: now } }); // kept for the teacher's history
        if (newFiles.rows.length) await tx.submissionAttachment.createMany({ data: newFiles.rows.map((r) => ({ ...r, submissionId: sub.id, revisionNo })) });
        await tx.submissionRevision.create({ data: { submissionId: sub.id, revisionNo, textAnswer: text, linkUrl: link.url, fileCount: kept.length + newFiles.rows.length, isLate: verdict.isLate, submittedAt: now } });
        return { ok: true as const, isLate: verdict.isLate, revisionNo };
      });
    } catch (e) {
      if (attempt === 0 && e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue; // two first submissions at once: the second one becomes a resubmission
      throw e;
    }
  }
  return no("invalid");
}

/** Profile figures of one student: share of the published assignments they sent, and the average score. */
export async function homeworkProgressOf(studentId: string) {
  const groups = await activeGroupIds(studentId);
  if (!groups.length) return studentProgress([]);
  const rows = await db.assignment.findMany({ where: { groupId: { in: groups }, status: { in: ["PUBLISHED", "CLOSED"] } }, select: { maxScore: true, submissions: { where: { studentId }, select: { status: true, score: true } } } });
  return studentProgress(rows.map((r) => { const s = r.submissions[0]; return { maxScore: r.maxScore, submitted: !!s, score: s?.status === "GRADED" ? s.score : null }; }));
}

// ================================================================ file access
/** Who may read which stored homework file: the access rule behind /api/homework/file. Null = no access (and no hint whether it exists). */
export async function homeworkFile(user: U, kind: string, id: string) {
  if (kind === "a") {
    const f = await db.assignmentAttachment.findUnique({ where: { id }, include: { assignment: { select: { status: true, groupId: true, group: { select: { teacherId: true } } } } } });
    if (!f) return null;
    if (user.role === "STUDENT") {
      const fa = await groupFacts(f.assignment.groupId);
      return fa && can(user, "homework:read", { memberIds: fa.memberIds, published: isPublishedOrClosed(f.assignment.status) }) ? f : null;
    }
    if (user.role === "PARENT") { // read-only: the task files of a group one of their ACTIVE children is in, once published
      const [fa, linked] = await Promise.all([groupFacts(f.assignment.groupId), activeChildIds(user.id)]);
      return fa && isPublishedOrClosed(f.assignment.status) && linked.some((c) => fa.memberIds.includes(c) && can(user, "child:read", { id: c, linkedChildIds: linked })) ? f : null;
    }
    return can(user, "homework:read", { teacherId: f.assignment.group.teacherId }) ? f : null;
  }
  if (kind === "s") {
    const f = await db.submissionAttachment.findUnique({ where: { id }, include: { submission: { select: { studentId: true, assignment: { select: { group: { select: { teacherId: true } } } } } } } });
    if (!f) return null;
    if (user.role === "STUDENT") return can(user, "homework:readOwn", { id: f.submission.studentId }) ? f : null; // only their own work
    if (user.role === "PARENT") { // only their own child's CURRENT files
      const linked = await activeChildIds(user.id);
      return !f.removedAt && can(user, "child:read", { id: f.submission.studentId, linkedChildIds: linked }) ? f : null;
    }
    return can(user, "homework:review", { teacherId: f.submission.assignment.group.teacherId }) ? f : null;
  }
  return null;
}

// ================================================================ form options
/** What the task form may choose from: the groups this person may assign to, plus (optional) lessons and materials they may link. */
export async function homeworkFormOptions(user: U) {
  const [groups, lessons, materials] = await Promise.all([
    assignableGroups(user),
    db.lesson.findMany({ where: { status: "PUBLISHED", unit: { course: await courseWhere(user) } }, orderBy: [{ unit: { course: { title: "asc" } } }, { unit: { order: "asc" } }, { order: "asc" }], take: 300, select: { id: true, title: true, unit: { select: { course: { select: { title: true } } } } } }),
    db.material.findMany({ where: await materialWhere(user), orderBy: { title: "asc" }, take: 300, select: { id: true, title: true } }),
  ]);
  return { groups: groups.map((g) => ({ id: g.id, name: g.name })), lessons: lessons.map((l) => ({ id: l.id, title: `${l.unit.course.title} · ${l.title}` })), materials };
}
