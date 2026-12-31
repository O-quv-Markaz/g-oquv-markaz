import type { Role } from "./access";

export interface Actor { id: string; role: Role | string; status?: string }

export type Action =
  | "teacher:list" | "teacher:create" | "teacher:read" | "teacher:update" | "teacher:setStatus" | "teacher:resetPassword"
  | "student:list" | "student:pick" | "student:read" | "student:create" | "student:update" | "student:setStatus" | "student:resetPassword"
  | "group:list" | "group:create" | "group:read" | "group:update" | "group:archive" | "group:duplicate"
  | "group:manageStudents" | "group:overrideConflicts"
  | "schedule:read"
  // Step 4: QR attendance
  | "attendance:scan" | "attendance:read" | "attendance:readStudent" | "attendance:override"
  | "lesson:cancel" | "lesson:uncancel" | "qr:view" | "qr:manage" | "settings:attendance"
  // Step 5: payments and debtors. Money is the admin's; a student may read only their own.
  | "payment:read" | "payment:record" | "payment:void" | "invoice:adjust" | "billing:manage" | "settings:billing"
  | "billing:list" | "billing:readGroup" | "billing:readCenter"
  // Step 6: learning area and materials library (payment status never affects any of these)
  | "content:create" | "content:edit" | "content:view" | "content:visibilityAll" | "content:assign" | "learning:progress" | "progress:record" | "settings:learning"
  // Step 7A: XP, leaderboards, notifications, practice. Students only ever touch their OWN xp / cards / notifications / settings.
  | "xp:readOwn" | "notification:own" | "practice:use" | "leaderboard:group" | "leaderboard:center" | "leaderboard:fullNames" | "leaderboard:privacy"
  // Step 7B: teacher quizzes and duels
  | "quiz:create" | "quiz:edit" | "quiz:assign" | "quiz:results" | "quiz:grantAttempt" | "quiz:take" | "attempt:read" | "duel:play" | "duel:read" | "settings:duels"
  // Step 8A: center profile, announcements, holidays, reports and exports, audit log, attention card
  | "center:manage" | "announcement:create" | "announcement:edit" | "announcement:audience" | "announcement:read" | "holiday:manage" | "audit:read"
  | "report:view" | "report:finance" | "export:list" | "export:phones" | "attention:view"
  // Step 8B: accounting is ADMIN only; a teacher reads only their OWN statements, and only once approved or paid
  | "expense:manage" | "payroll:manage" | "pnl:view" | "payroll:readOwn"
  // Step C1: Telegram, notification settings, message log, users and roles. Linking Telegram: own account, or a student (student itself,
  // admin, or a teacher of that student). Everything else is admin only.
  | "telegram:linkSelf" | "telegram:linkStudent" | "settings:notifications" | "settings:payments" | "messages:read" | "users:manage" | "telegram:simulate"
  // Step 3 (homework): access always follows the GROUP. The group's current teacher and the admin create / edit / publish / review; a student with an
  // ACTIVE enrollment in the group reads PUBLISHED or CLOSED assignments and sends and reads only their OWN work.
  | "homework:create" | "homework:assign" | "homework:manage" | "homework:review" | "homework:read" | "homework:submit" | "homework:readOwn"
  // Stage 4 (parents): the admin creates, connects and disconnects parents; a teacher sees the parents of students of their own groups when the
  // setting allows it; a PARENT reads ONLY children with an ACTIVE link and can do nothing else (every write action falls through to false).
  | "parent:manage" | "parent:list" | "child:read"
  | "import:students"
  // Stage 6: payment receipts. A student sends / reads their own, a parent those of a linked child; only the admin reviews (approves / rejects).
  | "receipt:submit" | "receipt:read" | "receipt:review"
  // Picture story: only the admin uploads books and builds exercises; a student plays what is published to one of their ACTIVE groups.
  | "picture:manage" | "picture:play"
  // Sunday competitions: admin and teachers run them (teachers: only competitions they created, only their own groups); students only read finished results.
  | "game:manage" | "game:view";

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
  /** payments: the Setting "teachersCanRecordPayments" (default true) */
  teachersCanRecord?: boolean;
  /** content: who created the course / material, the owners of the groups it is being assigned to, whether it is published,
   *  and (students) whether visibility + an ACTIVE group entitle them to it (computed by src/lib/content-access.ts) */
  createdById?: string;
  targetTeacherIds?: (string | null)[];
  published?: boolean;
  entitled?: boolean;
  /** announcements: ALL_STUDENTS | GROUPS | TEACHERS | EVERYONE */
  audience?: string;
  /** payroll: DRAFT | APPROVED | PAID */
  statementStatus?: string;
  /** parents: the student ids this PARENT has an ACTIVE link to (loaded from ParentStudent, never from the client); `id` is the child asked for */
  linkedChildIds?: string[];
  /** parents: the Setting "teacher sees parent phone" (default true) */
  teacherSeesParents?: boolean;
}

/**
 * The single permission check used by every server action, API route and page loader.
 *  ADMIN   everything.
 *  TEACHER own groups, students of own groups (read), may add/remove/transfer students inside own groups.
 *  STUDENT read-only: own group, own schedule, own teachers.
 *  PARENT  read-only: only the children linked (ACTIVE) to them; nothing else, no write of any kind.
 * Deactivated actors can do nothing.
 */
export function can(actor: Actor | null | undefined, action: Action, res: Resource = {}): boolean {
  if (!actor) return false;
  if (actor.status && actor.status !== "ACTIVE") return false;
  // The center QR is for students only: staff never scan, students never see it.
  if (action === "attendance:scan") return actor.role === "STUDENT";
  if (action === "qr:view") return actor.role === "ADMIN" || actor.role === "TEACHER";
  if (actor.role === "ADMIN") return true;

  if (actor.role === "TEACHER") {
    const owns = !!res.teacherId && res.teacherId === actor.id;
    switch (action) {
      case "game:manage":
        return !res.createdById || res.createdById === actor.id; // a competition is its creator's; a new one has no owner yet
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
      case "attendance:read":
      case "attendance:override":
      case "lesson:cancel":
        return owns;
      case "attendance:readStudent":
      case "student:read":
        return !!res.groupTeacherIds?.includes(actor.id);
      case "teacher:read":
        return res.id === actor.id; // only their own record
      case "parent:list":
        return res.teacherSeesParents !== false && !!res.groupTeacherIds?.includes(actor.id); // contact: students of their own groups, unless the admin switched it off
      // Money: a teacher sees payment status of students of their own groups, records payments for them only while the
      // admin allows it, and never voids or adjusts. Group totals only for their own groups; never center-wide totals.
      case "billing:list":
        return true; // the lists themselves are scoped to the teacher's groups by the loaders
      case "payment:read":
        return !!res.groupTeacherIds?.includes(actor.id);
      case "payment:record":
        return res.teachersCanRecord !== false && !!res.groupTeacherIds?.includes(actor.id);
      case "billing:readGroup":
        return owns;
      // Learning: a teacher creates content, edits only their OWN, assigns only to their OWN groups, never makes it visible to
      // everybody, sees published content of others (to attach it) and progress of students in their own groups.
      case "content:create":
        return true;
      case "content:edit":
        return !!res.createdById && res.createdById === actor.id;
      case "content:view":
        return res.published === true || res.createdById === actor.id;
      case "content:assign":
        return (res.targetTeacherIds ?? []).every((t) => t === actor.id);
      case "learning:progress":
        return owns;
      // Step 7A: a teacher sees leaderboards of their OWN groups (with full names), never the whole center; notifications are their own
      case "leaderboard:group":
        return owns;
      case "leaderboard:fullNames":
        return true;
      case "notification:own":
      case "telegram:linkSelf":
        return res.id === actor.id;
      case "telegram:linkStudent":
        return !!res.groupTeacherIds?.includes(actor.id);
      // Quizzes: create, edit only OWN, assign only to OWN groups, see results / grant attempts only for students of OWN groups
      case "quiz:create":
        return true;
      case "quiz:edit":
        return !!res.createdById && res.createdById === actor.id;
      case "quiz:assign":
        return (res.targetTeacherIds ?? []).every((t) => t === actor.id);
      case "quiz:results":
        return owns || !!res.groupTeacherIds?.includes(actor.id);
      case "quiz:grantAttempt":
        return !!res.groupTeacherIds?.includes(actor.id);
      // Homework: any teacher may create; assigning needs ALL target groups to be their own; manage / review / read follow the group's teacher
      case "homework:create":
        return true;
      case "homework:assign":
        return (res.targetTeacherIds ?? []).length > 0 && (res.targetTeacherIds ?? []).every((t) => t === actor.id);
      case "homework:manage":
      case "homework:review":
      case "homework:read":
        return owns;
      // Step 8A: a teacher posts announcements only to their OWN groups, sees reports and exports of their OWN groups (never finance,
      // never phone numbers), and gets the "needs attention" subset. Center profile, holidays and the audit log are admin only.
      case "announcement:create":
      case "report:view":
      case "export:list":
      case "attention:view":
        return true;
      case "payroll:readOwn":
        return res.id === actor.id && (res.statementStatus === "APPROVED" || res.statementStatus === "PAID");
      case "announcement:edit":
        return !!res.createdById && res.createdById === actor.id;
      case "announcement:audience":
        return res.audience === "GROUPS" && (res.targetTeacherIds ?? []).length > 0 && (res.targetTeacherIds ?? []).every((t) => t === actor.id);
      default:
        return false; // teacher:* management, student writes, override conflicts, all money actions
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
      case "attendance:readStudent":
      case "payment:read":
      case "receipt:submit":
      case "receipt:read":
        return res.id === actor.id; // own invoices, payments and receipts only
      case "game:view":
        return true; // finished results only; the loaders never return questions or answers
      case "content:view":
      case "picture:play":
        return res.entitled === true && res.published === true; // PUBLISHED and visible to ALL or one of their ACTIVE groups
      case "progress:record":
      case "xp:readOwn":
      case "practice:use":
      case "notification:own":
      case "telegram:linkSelf":
      case "telegram:linkStudent":
      case "leaderboard:privacy":
        return res.id === actor.id;
      case "leaderboard:group":
        return !!res.memberIds?.includes(actor.id); // only their own ACTIVE group
      case "leaderboard:center":
        return true; // students see the whole-center board (privacy-limited fields only)
      // Quizzes: only PUBLISHED quizzes of their ACTIVE groups (the caller also checks the open / close window); own attempts only
      case "quiz:take":
        return res.entitled === true && res.published === true;
      case "attempt:read":
      case "duel:play":
        return res.id === actor.id;
      case "duel:read":
        return !!res.memberIds?.includes(actor.id); // the two players of that duel
      // Homework: only for a group they are an ACTIVE member of; published (or closed) assignments; their own submissions
      case "homework:read":
      case "homework:submit":
        return !!res.memberIds?.includes(actor.id) && res.published === true;
      case "homework:readOwn":
        return res.id === actor.id;
      case "announcement:read":
        return res.entitled === true; // computed by the loader: addressed to this student and published, not expired
      default:
        return false;
    }
  }
  if (actor.role === "PARENT") {
    switch (action) {
      case "child:read":
      case "receipt:submit": // a parent sends and reads receipts of an ACTIVELY linked child only
      case "receipt:read":
        return !!res.id && !!res.linkedChildIds?.includes(res.id);
      case "notification:own":
      case "telegram:linkSelf":
        return res.id === actor.id;
      default:
        return false; // read-only role: every create / update / delete / grade / submit / pay action is refused here
    }
  }
  return false;
}
