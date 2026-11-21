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
];

describe("ADMIN", () => {
  it("can do everything", () => {
    for (const a of ALL) expect(can(admin, a, {}), a).toBe(true);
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
    for (const a of ALL.filter((x) => !allowed.includes(x) && x !== "group:read" && x !== "teacher:read" && x !== "student:read")) {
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

describe("edge cases", () => {
  it("denies anonymous and deactivated actors", () => {
    expect(can(null, "schedule:read")).toBe(false);
    expect(can(undefined, "group:list")).toBe(false);
    expect(can({ ...admin, status: "INACTIVE" }, "group:list")).toBe(false);
    expect(can({ ...teacher, status: "ARCHIVED" }, "group:create")).toBe(false);
    expect(can({ ...admin, status: "ACTIVE" }, "group:list")).toBe(true);
  });
});
