import type { Role } from "./access";

export interface Actor { id: string; role: Role | string; status?: string }

export type Action =
  | "teacher:list" | "teacher:create" | "teacher:read" | "teacher:update" | "teacher:setStatus" | "teacher:resetPassword"
  | "student:list" | "student:pick" | "student:read" | "student:create" | "student:update" | "student:setStatus" | "student:resetPassword"
  | "group:list" | "group:create" | "group:read" | "group:update" | "group:archive" | "group:duplicate"
  | "group:manageStudents" | "group:overrideConflicts"
  | "schedule:read";

/** Facts about the target, loaded by the caller (never taken from the client). */
export interface Resource {
  /** group: the owning teacher */
  teacherId?: string | null;
  /** group: ids of students with an ACTIVE enrollment */
  memberIds?: string[];
  /** student: owners of every group the student is or was enrolled in */
  groupTeacherIds?: string[];
  /** teacher: id of the teacher record; studentIds = students currently in that teacher's groups */
  id?: string;
  studentIds?: string[];
}

/**
 * The single permission check used by every server action, API route and page loader.
 *  ADMIN   everything.
 *  TEACHER own groups, students of own groups (read), may add/remove/transfer students inside own groups.
 *  STUDENT read-only: own group, own schedule, own teachers.
 * Deactivated actors can do nothing.
 */
export function can(actor: Actor | null | undefined, action: Action, res: Resource = {}): boolean {
  if (!actor) return false;
  if (actor.status && actor.status !== "ACTIVE") return false;
  if (actor.role === "ADMIN") return true;

  if (actor.role === "TEACHER") {
    const owns = !!res.teacherId && res.teacherId === actor.id;
    switch (action) {
      case "group:list":
      case "group:create":
      case "student:list":
      case "student:pick":
      case "schedule:read":
        return true;
      case "group:read":
      case "group:update":
      case "group:archive":
      case "group:duplicate":
      case "group:manageStudents":
        return owns;
      case "student:read":
        return !!res.groupTeacherIds?.includes(actor.id);
      case "teacher:read":
        return res.id === actor.id; // only their own record
      default:
        return false; // teacher:* management, student writes, override conflicts
    }
  }

  if (actor.role === "STUDENT") {
    switch (action) {
      case "schedule:read":
        return true;
      case "group:read":
        return !!res.memberIds?.includes(actor.id);
      case "teacher:read":
        return !!res.studentIds?.includes(actor.id);
      case "student:read":
        return res.id === actor.id;
      default:
        return false;
    }
  }
  return false;
}
