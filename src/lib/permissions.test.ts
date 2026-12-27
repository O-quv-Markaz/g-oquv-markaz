import { describe, expect, it } from "vitest";
import { can, type Action, type Actor } from "./permissions";

const admin: Actor = { id: "a1", role: "ADMIN" };
const teacher: Actor = { id: "t1", role: "TEACHER" };
const student: Actor = { id: "s1", role: "STUDENT" };

const ALL: Action[] = [
  "teacher:list", "teacher:create", "teacher:read", "teacher:update", "teacher:setStatus", "teacher:resetPassword",
  "student:list", "student:pick", "student:read", "student:create", "student:update", "student:setStatus", "student:resetPassword",
  "group:list", "group:create", "group:read", "group:update", "group:archive", "group:duplicate", "group:manageStudents", "group:overrideConflicts",
  "schedule:read",
  "attendance:scan", "attendance:read", "attendance:readStudent", "attendance:override", "lesson:cancel", "lesson:uncancel", "qr:view", "qr:manage", "settings:attendance",
];

describe("ADMIN", () => {
  it("can do everything (except scanning, which is for students)", () => {
    for (const a of ALL.filter((x) => x !== "attendance:scan")) expect(can(admin, a, {}), a).toBe(true);
  });
});

describe("TEACHER", () => {
  it("can create groups and list groups/students (scoped by loaders)", () => {
    for (const a of ["group:create", "group:list", "student:list", "student:pick", "schedule:read"] as Action[]) expect(can(teacher, a), a).toBe(true);
  });
  it("manages only their OWN groups", () => {
    for (const a of ["group:read", "group:update", "group:archive", "group:duplicate", "group:manageStudents"] as Action[]) {
      expect(can(teacher, a, { teacherId: "t1" }), `${a} own`).toBe(true);
      expect(can(teacher, a, { teacherId: "t2" }), `${a} other`).toBe(false);
      expect(can(teacher, a, { teacherId: null }), `${a} unassigned`).toBe(false);
      expect(can(teacher, a, {}), `${a} no resource`).toBe(false);
    }
  });
  it("reads only students of their own groups", () => {
    expect(can(teacher, "student:read", { groupTeacherIds: ["t2", "t1"] })).toBe(true);
    expect(can(teacher, "student:read", { groupTeacherIds: ["t2"] })).toBe(false);
    expect(can(teacher, "student:read", { groupTeacherIds: [] })).toBe(false);
  });
  it("cannot manage teachers or write students", () => {
    for (const a of ["teacher:list", "teacher:create", "teacher:update", "teacher:setStatus", "teacher:resetPassword", "student:create", "student:update", "student:setStatus", "student:resetPassword", "group:overrideConflicts"] as Action[]) {
      expect(can(teacher, a, { teacherId: "t1", id: "t1" }), a).toBe(false);
    }
  });
  it("can read only their own teacher record", () => {
    expect(can(teacher, "teacher:read", { id: "t1" })).toBe(true);
    expect(can(teacher, "teacher:read", { id: "t2" })).toBe(false);
  });
});

describe("STUDENT", () => {
  it("is read-only", () => {
    const allowed: Action[] = ["schedule:read"];
    for (const a of ALL.filter((x) => !allowed.includes(x) && !["group:read", "teacher:read", "student:read", "attendance:scan", "attendance:readStudent"].includes(x))) {
      expect(can(student, a, { teacherId: "s1", memberIds: ["s1"], id: "s1" }), a).toBe(false);
    }
    expect(can(student, "schedule:read")).toBe(true);
  });
  it("reads their own group only", () => {
    expect(can(student, "group:read", { memberIds: ["s1", "s2"] })).toBe(true);
    expect(can(student, "group:read", { memberIds: ["s2"] })).toBe(false);
    expect(can(student, "group:read", {})).toBe(false);
  });
  it("reads only teachers of their own groups and only themselves as a student", () => {
    expect(can(student, "teacher:read", { id: "t1", studentIds: ["s1"] })).toBe(true);
    expect(can(student, "teacher:read", { id: "t1", studentIds: ["s9"] })).toBe(false);
    expect(can(student, "student:read", { id: "s1" })).toBe(true);
    expect(can(student, "student:read", { id: "s2" })).toBe(false);
  });
});

describe("QR attendance permissions (Step 4)", () => {
  it("only students scan; staff and anonymous users cannot", () => {
    expect(can(student, "attendance:scan")).toBe(true);
    expect(can(teacher, "attendance:scan")).toBe(false);
    expect(can(admin, "attendance:scan")).toBe(false);
    expect(can(null, "attendance:scan")).toBe(false);
    expect(can({ ...student, status: "INACTIVE" }, "attendance:scan")).toBe(false);
  });
  it("students never see or manage the center QR", () => {
    expect(can(student, "qr:view")).toBe(false);
    expect(can(student, "qr:manage")).toBe(false);
    expect(can(teacher, "qr:view")).toBe(true);
    expect(can(admin, "qr:view")).toBe(true);
  });
  it("only admins regenerate the QR, change geofence settings and un-cancel lessons", () => {
    for (const a of ["qr:manage", "settings:attendance", "lesson:uncancel"] as Action[]) {
      expect(can(admin, a), `${a} admin`).toBe(true);
      expect(can(teacher, a, { teacherId: "t1" }), `${a} teacher`).toBe(false);
      expect(can(student, a, { memberIds: ["s1"] }), `${a} student`).toBe(false);
    }
  });
  it("teachers read, override and cancel only in their OWN groups", () => {
    for (const a of ["attendance:read", "attendance:override", "lesson:cancel"] as Action[]) {
      expect(can(teacher, a, { teacherId: "t1" }), `${a} own`).toBe(true);
      expect(can(teacher, a, { teacherId: "t2" }), `${a} other`).toBe(false);
      expect(can(teacher, a, {}), `${a} none`).toBe(false);
      expect(can(admin, a, { teacherId: "t2" }), `${a} admin`).toBe(true);
      expect(can(student, a, { teacherId: "s1" }), `${a} student`).toBe(false);
    }
  });
  it("attendance of one student: admin, their teachers and the student themselves", () => {
    expect(can(admin, "attendance:readStudent", { id: "s9" })).toBe(true);
    expect(can(teacher, "attendance:readStudent", { id: "s9", groupTeacherIds: ["t1"] })).toBe(true);
    expect(can(teacher, "attendance:readStudent", { id: "s9", groupTeacherIds: ["t2"] })).toBe(false);
    expect(can(student, "attendance:readStudent", { id: "s1" })).toBe(true);
    expect(can(student, "attendance:readStudent", { id: "s2" })).toBe(false);
  });
});

describe("money (Step 5)", () => {
  const adminOnly: Action[] = ["payment:void", "invoice:adjust", "billing:manage", "settings:billing", "billing:readCenter"];
  it("only admins void, adjust, change settings and see center-wide totals", () => {
    for (const a of adminOnly) {
      expect(can(admin, a), `${a} admin`).toBe(true);
      expect(can(teacher, a, { teacherId: "t1", groupTeacherIds: ["t1"] }), `${a} teacher`).toBe(false);
      expect(can(student, a, { id: "s1" }), `${a} student`).toBe(false);
    }
  });
  it("a student reads only their own payments and never records", () => {
    expect(can(admin, "payment:read", { id: "s9" })).toBe(true);
    expect(can(student, "payment:read", { id: "s1" })).toBe(true);
    expect(can(student, "payment:read", { id: "s2" })).toBe(false);
    expect(can(student, "payment:record", { groupTeacherIds: ["t1"], teachersCanRecord: true })).toBe(false);
    expect(can(student, "billing:list")).toBe(false);
  });
  it("a teacher sees and records payments only for students of their OWN groups", () => {
    expect(can(teacher, "payment:read", { id: "s9", groupTeacherIds: ["t1"] })).toBe(true);
    expect(can(teacher, "payment:read", { id: "s9", groupTeacherIds: ["t2"] })).toBe(false);
    expect(can(teacher, "payment:read", { id: "s9" })).toBe(false);
    expect(can(teacher, "payment:record", { groupTeacherIds: ["t1"], teachersCanRecord: true })).toBe(true);
    expect(can(teacher, "payment:record", { groupTeacherIds: ["t1", "t2"] })).toBe(true); // setting defaults to on
    expect(can(teacher, "payment:record", { groupTeacherIds: ["t2"], teachersCanRecord: true })).toBe(false);
  });
  it("the admin switch teachersCanRecordPayments turns recording off for teachers only", () => {
    expect(can(teacher, "payment:record", { groupTeacherIds: ["t1"], teachersCanRecord: false })).toBe(false);
    expect(can(teacher, "payment:read", { id: "s9", groupTeacherIds: ["t1"] })).toBe(true); // still sees the status
    expect(can(admin, "payment:record", { groupTeacherIds: ["t1"], teachersCanRecord: false })).toBe(true);
  });
  it("group totals: own groups only for teachers", () => {
    expect(can(teacher, "billing:readGroup", { teacherId: "t1" })).toBe(true);
    expect(can(teacher, "billing:readGroup", { teacherId: "t2" })).toBe(false);
    expect(can(admin, "billing:readGroup", { teacherId: "t2" })).toBe(true);
    expect(can(teacher, "billing:list")).toBe(true);
    expect(can(admin, "billing:list")).toBe(true);
  });
  it("deactivated admins cannot touch money", () => { expect(can({ ...admin, status: "INACTIVE" }, "payment:record")).toBe(false); });
});

describe("learning content (Step 6)", () => {
  it("admin: everything, including visibility for ALL students", () => {
    for (const a of ["content:create", "content:edit", "content:view", "content:visibilityAll", "content:assign", "learning:progress", "settings:learning"] as Action[]) expect(can(admin, a, { createdById: "t9", teacherId: "t9", targetTeacherIds: ["t9"] }), a).toBe(true);
  });
  it("teacher: creates, edits only own, never sets ALL, assigns only to own groups", () => {
    expect(can(teacher, "content:create")).toBe(true);
    expect(can(teacher, "content:edit", { createdById: "t1" })).toBe(true);
    expect(can(teacher, "content:edit", { createdById: "t2" })).toBe(false);
    expect(can(teacher, "content:edit", {})).toBe(false);
    expect(can(teacher, "content:visibilityAll")).toBe(false);
    expect(can(teacher, "content:assign", { targetTeacherIds: ["t1", "t1"] })).toBe(true);
    expect(can(teacher, "content:assign", { targetTeacherIds: ["t1", "t2"] })).toBe(false);
    expect(can(teacher, "content:assign", { targetTeacherIds: ["t1", null] })).toBe(false);
    expect(can(teacher, "settings:learning")).toBe(false);
  });
  it("teacher sees published content of others, drafts only their own, progress of own groups only", () => {
    expect(can(teacher, "content:view", { createdById: "t2", published: true })).toBe(true);
    expect(can(teacher, "content:view", { createdById: "t2", published: false })).toBe(false);
    expect(can(teacher, "content:view", { createdById: "t1", published: false })).toBe(true);
    expect(can(teacher, "learning:progress", { teacherId: "t1" })).toBe(true);
    expect(can(teacher, "learning:progress", { teacherId: "t2" })).toBe(false);
  });
  it("student: read-only, only published + entitled content, only own progress", () => {
    expect(can(student, "content:view", { published: true, entitled: true })).toBe(true);
    expect(can(student, "content:view", { published: true, entitled: false })).toBe(false);
    expect(can(student, "content:view", { published: false, entitled: true })).toBe(false); // draft / archived
    expect(can(student, "content:view", { createdById: "s1", published: true })).toBe(false);
    for (const a of ["content:create", "content:edit", "content:assign", "content:visibilityAll", "learning:progress", "settings:learning"] as Action[]) expect(can(student, a, { createdById: "s1", teacherId: "s1", targetTeacherIds: [] }), a).toBe(false);
    expect(can(student, "progress:record", { id: "s1" })).toBe(true);
    expect(can(student, "progress:record", { id: "s2" })).toBe(false);
    expect(can(teacher, "progress:record", { id: "t1" })).toBe(false);
  });
  it("deactivated actors and anonymous can do nothing", () => {
    expect(can({ ...teacher, status: "INACTIVE" }, "content:create")).toBe(false);
    expect(can(null, "content:view", { published: true, entitled: true })).toBe(false);
  });
});

describe("XP, leaderboards, notifications, practice (Step 7A)", () => {
  it("students touch only their own xp, cards, notifications and privacy switch", () => {
    for (const a of ["xp:readOwn", "practice:use", "notification:own", "leaderboard:privacy"] as Action[]) {
      expect(can(student, a, { id: "s1" }), a).toBe(true);
      expect(can(student, a, { id: "s2" }), a).toBe(false);
      expect(can(student, a, {}), a).toBe(false);
    }
  });
  it("leaderboards: student own group only, teacher own groups only, admin all; full names only for staff", () => {
    expect(can(student, "leaderboard:group", { memberIds: ["s1", "s2"] })).toBe(true);
    expect(can(student, "leaderboard:group", { memberIds: ["s2"] })).toBe(false);
    expect(can(student, "leaderboard:center")).toBe(true);
    expect(can(student, "leaderboard:fullNames")).toBe(false);
    expect(can(teacher, "leaderboard:group", { teacherId: "t1" })).toBe(true);
    expect(can(teacher, "leaderboard:group", { teacherId: "t2" })).toBe(false);
    expect(can(teacher, "leaderboard:center")).toBe(false);
    expect(can(teacher, "leaderboard:fullNames")).toBe(true);
    expect(can(admin, "leaderboard:center")).toBe(true);
    expect(can(admin, "leaderboard:group", { teacherId: "anyone" })).toBe(true);
  });
  it("teachers cannot practice or change student privacy; notifications are own-only", () => {
    expect(can(teacher, "practice:use", { id: "t1" })).toBe(false);
    expect(can(teacher, "leaderboard:privacy", { id: "t1" })).toBe(false);
    expect(can(teacher, "notification:own", { id: "t1" })).toBe(true);
    expect(can(teacher, "notification:own", { id: "t2" })).toBe(false);
    expect(can({ ...student, status: "INACTIVE" }, "practice:use", { id: "s1" })).toBe(false);
  });
});

describe("quizzes and duels (Step 7B)", () => {
  it("teacher: creates, edits only own, assigns only to own groups, results only for own groups' students", () => {
    expect(can(teacher, "quiz:create")).toBe(true);
    expect(can(teacher, "quiz:edit", { createdById: "t1" })).toBe(true);
    expect(can(teacher, "quiz:edit", { createdById: "t2" })).toBe(false);
    expect(can(teacher, "quiz:assign", { targetTeacherIds: ["t1", "t1"] })).toBe(true);
    expect(can(teacher, "quiz:assign", { targetTeacherIds: ["t1", "t2"] })).toBe(false);
    expect(can(teacher, "quiz:results", { teacherId: "t1" })).toBe(true);
    expect(can(teacher, "quiz:results", { teacherId: "t2" })).toBe(false);
    expect(can(teacher, "quiz:grantAttempt", { groupTeacherIds: ["t1"] })).toBe(true);
    expect(can(teacher, "quiz:grantAttempt", { groupTeacherIds: ["t2"] })).toBe(false);
    expect(can(teacher, "settings:duels")).toBe(false);
  });
  it("admin does everything", () => {
    for (const a of ["quiz:edit", "quiz:assign", "quiz:results", "quiz:grantAttempt", "settings:duels"] as Action[]) expect(can(admin, a, {}), a).toBe(true);
  });
  it("student: only entitled PUBLISHED quizzes, only own attempts, only duels they play in; never staff actions", () => {
    expect(can(student, "quiz:take", { entitled: true, published: true })).toBe(true);
    expect(can(student, "quiz:take", { entitled: false, published: true })).toBe(false);
    expect(can(student, "quiz:take", { entitled: true, published: false })).toBe(false);
    expect(can(student, "attempt:read", { id: "s1" })).toBe(true);
    expect(can(student, "attempt:read", { id: "s2" })).toBe(false);
    expect(can(student, "duel:play", { id: "s1" })).toBe(true);
    expect(can(student, "duel:play", { id: "s2" })).toBe(false);
    expect(can(student, "duel:read", { memberIds: ["s1", "s2"] })).toBe(true);
    expect(can(student, "duel:read", { memberIds: ["s2", "s3"] })).toBe(false);
    for (const a of ["quiz:create", "quiz:edit", "quiz:assign", "quiz:results", "quiz:grantAttempt", "settings:duels"] as Action[]) expect(can(student, a, { createdById: "s1", groupTeacherIds: ["s1"], teacherId: "s1", targetTeacherIds: [] }), a).toBe(false);
  });
  it("teachers do not duel", () => { expect(can(teacher, "duel:play", { id: "t1" })).toBe(false); expect(can(teacher, "duel:read", { memberIds: ["t1"] })).toBe(false); });
});

describe("center, announcements, holidays, reports, audit (Step 8A)", () => {
  const adminOnly: Action[] = ["center:manage", "holiday:manage", "audit:read", "report:finance", "export:phones"];
  it("admin can do everything", () => { for (const a of [...adminOnly, "announcement:audience", "announcement:edit", "report:view", "export:list", "attention:view"] as Action[]) expect(can(admin, a, {}), a).toBe(true); });
  it("center profile, holidays, audit log, finance reports and phone exports are ADMIN only", () => {
    for (const a of adminOnly) { expect(can(teacher, a, { id: "t1" }), a).toBe(false); expect(can(student, a, { id: "s1" }), a).toBe(false); }
  });
  it("teacher: announcements only to OWN groups, edits only own posts", () => {
    expect(can(teacher, "announcement:create")).toBe(true);
    expect(can(teacher, "announcement:audience", { audience: "GROUPS", targetTeacherIds: ["t1"] })).toBe(true);
    expect(can(teacher, "announcement:audience", { audience: "GROUPS", targetTeacherIds: ["t1", "t2"] })).toBe(false);
    expect(can(teacher, "announcement:audience", { audience: "GROUPS", targetTeacherIds: [] })).toBe(false);
    for (const aud of ["ALL_STUDENTS", "TEACHERS", "EVERYONE"]) expect(can(teacher, "announcement:audience", { audience: aud, targetTeacherIds: ["t1"] }), aud).toBe(false);
    expect(can(teacher, "announcement:edit", { createdById: "t1" })).toBe(true);
    expect(can(teacher, "announcement:edit", { createdById: "t2" })).toBe(false);
  });
  it("teacher: reports, exports and the attention card yes; finance no", () => { for (const a of ["report:view", "export:list", "attention:view"] as Action[]) expect(can(teacher, a), a).toBe(true); expect(can(teacher, "report:finance")).toBe(false); });
  it("student: only announcements addressed to them; no staff action", () => {
    expect(can(student, "announcement:read", { entitled: true })).toBe(true);
    expect(can(student, "announcement:read", { entitled: false })).toBe(false);
    for (const a of ["announcement:create", "announcement:edit", "announcement:audience", "report:view", "export:list", "attention:view"] as Action[]) expect(can(student, a, { createdById: "s1", audience: "GROUPS", targetTeacherIds: ["s1"] }), a).toBe(false);
  });
  it("deactivated actors can do nothing", () => { expect(can({ ...admin, status: "INACTIVE" }, "center:manage")).toBe(false); });
});

describe("accounting (Step 8B)", () => {
  const adminOnly: Action[] = ["expense:manage", "payroll:manage", "pnl:view"];
  it("expenses, pay configs, payroll runs, approval, payout and P&L are ADMIN only", () => {
    for (const a of adminOnly) { expect(can(admin, a, {}), a).toBe(true); expect(can(teacher, a, { id: "t1", statementStatus: "PAID" }), a).toBe(false); expect(can(student, a, { id: "s1" }), a).toBe(false); }
  });
  it("a teacher reads only their OWN statements, and only when APPROVED or PAID (never drafts)", () => {
    expect(can(teacher, "payroll:readOwn", { id: "t1", statementStatus: "APPROVED" })).toBe(true);
    expect(can(teacher, "payroll:readOwn", { id: "t1", statementStatus: "PAID" })).toBe(true);
    expect(can(teacher, "payroll:readOwn", { id: "t1", statementStatus: "DRAFT" })).toBe(false);
    expect(can(teacher, "payroll:readOwn", { id: "t2", statementStatus: "PAID" })).toBe(false);
    expect(can(teacher, "payroll:readOwn", { statementStatus: "PAID" })).toBe(false);
    expect(can({ ...teacher, status: "INACTIVE" }, "payroll:readOwn", { id: "t1", statementStatus: "PAID" })).toBe(false);
  });
  it("students get nothing", () => { expect(can(student, "payroll:readOwn", { id: "s1", statementStatus: "PAID" })).toBe(false); });
});

describe("edge cases", () => {
  it("denies anonymous and deactivated actors", () => {
    expect(can(null, "schedule:read")).toBe(false);
    expect(can(undefined, "group:list")).toBe(false);
    expect(can({ ...admin, status: "INACTIVE" }, "group:list")).toBe(false);
    expect(can({ ...teacher, status: "ARCHIVED" }, "group:create")).toBe(false);
    expect(can({ ...admin, status: "ACTIVE" }, "group:list")).toBe(true);
  });
});

describe("homework permissions", () => {
  const admin = { id: "a", role: "ADMIN" }, t1 = { id: "t1", role: "TEACHER" }, st = { id: "s1", role: "STUDENT" };
  it("a teacher assigns only to groups they own; the admin to any; a student never", () => {
    expect(can(t1, "homework:create")).toBe(true);
    expect(can(t1, "homework:assign", { targetTeacherIds: ["t1"] })).toBe(true);
    expect(can(t1, "homework:assign", { targetTeacherIds: ["t2"] })).toBe(false);
    expect(can(t1, "homework:assign", { targetTeacherIds: [null] })).toBe(false);
    expect(can(t1, "homework:assign", { targetTeacherIds: [] })).toBe(false);
    expect(can(admin, "homework:assign", { targetTeacherIds: ["t2"] })).toBe(true);
    expect(can(st, "homework:create")).toBe(false);
    expect(can(st, "homework:assign", { targetTeacherIds: ["t1"] })).toBe(false);
  });
  it("manage / review / read follow the group's teacher", () => {
    for (const a of ["homework:manage", "homework:review", "homework:read"] as const) {
      expect(can(t1, a, { teacherId: "t1" })).toBe(true);
      expect(can(t1, a, { teacherId: "t2" })).toBe(false);
      expect(can(admin, a, { teacherId: "t2" })).toBe(true);
    }
    expect(can(st, "homework:manage", { memberIds: ["s1"], published: true })).toBe(false);
    expect(can(st, "homework:review", { memberIds: ["s1"], published: true })).toBe(false);
  });
  it("a student reads and submits only in their own group, only when published, only their own work", () => {
    expect(can(st, "homework:read", { memberIds: ["s1", "s2"], published: true })).toBe(true);
    expect(can(st, "homework:read", { memberIds: ["s2"], published: true })).toBe(false);
    expect(can(st, "homework:read", { memberIds: ["s1"], published: false })).toBe(false);
    expect(can(st, "homework:submit", { memberIds: ["s1"], published: true })).toBe(true);
    expect(can(st, "homework:submit", { memberIds: [], published: true })).toBe(false);
    expect(can(st, "homework:readOwn", { id: "s1" })).toBe(true);
    expect(can(st, "homework:readOwn", { id: "s2" })).toBe(false);
  });
  it("a deactivated actor can do nothing", () => {
    expect(can({ ...t1, status: "INACTIVE" }, "homework:create")).toBe(false);
    expect(can({ ...st, status: "INACTIVE" }, "homework:read", { memberIds: ["s1"], published: true })).toBe(false);
  });
});

describe("payment receipts", () => {
  const stu: Actor = { id: "s1", role: "STUDENT" };
  const par: Actor = { id: "p1", role: "PARENT" };
  const tea: Actor = { id: "t1", role: "TEACHER" };
  it("a student acts only for themselves, a parent only for a linked child, a teacher never; only the admin reviews", () => {
    for (const a of ["receipt:submit", "receipt:read"] as const) {
      expect(can(stu, a, { id: "s1" })).toBe(true);
      expect(can(stu, a, { id: "s2" })).toBe(false);
      expect(can(par, a, { id: "s1", linkedChildIds: ["s1"] })).toBe(true);
      expect(can(par, a, { id: "s2", linkedChildIds: ["s1"] })).toBe(false);
      expect(can(par, a, { id: "s1", linkedChildIds: [] })).toBe(false);
      expect(can(tea, a, { id: "s1" })).toBe(false);
    }
    expect(can({ id: "a1", role: "ADMIN" }, "receipt:review")).toBe(true);
    for (const u of [stu, par, tea]) expect(can(u, "receipt:review")).toBe(false);
    expect(can({ ...stu, status: "INACTIVE" }, "receipt:submit", { id: "s1" })).toBe(false);
  });
});
