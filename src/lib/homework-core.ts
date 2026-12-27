/**
 * Homework rules. Pure (no database, no server-only): deadlines and lateness, the score range, what a student sees, sorting, stats and the
 * shape of an uploaded file key. Every server action goes through these functions, so the rules live (and are tested) in one place.
 */
import { toSafeLink } from "./learn-core";

export const ASSIGNMENT_STATUS = ["DRAFT", "PUBLISHED", "CLOSED"] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUS)[number];
export const SUBMISSION_STATUS = ["SUBMITTED", "LATE", "GRADED", "RETURNED"] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUS)[number];

export const HW_LIMITS = { title: 120, description: 5000, text: 10_000, link: 500, feedback: 2000, maxScore: 1000, filesPerAssignment: 10, filesPerSubmission: 10, fileName: 150 } as const;
export const DEFAULT_MAX_SCORE = 100;

/** Storage key of a homework upload: `h/<uploader id>/<32 hex>.<ext>` (assignment files: the teacher, submission files: the student). */
export const HW_KEY = /^h\/([\w-]+)\/([a-f0-9]{32})\.(pdf|docx?|pptx?|xlsx?|mp3|m4a|wav|ogg|webp)$/;
export function parseHwKey(key: string): { ownerId: string; ext: string } | null {
  const m = HW_KEY.exec(key);
  return m ? { ownerId: m[1]!, ext: m[3]! } : null;
}

// ---------------------------------------------------------------- deadline and lateness
export type SubmitJudgement = { ok: true; isLate: boolean } | { ok: false; code: "notPublished" | "closed" | "pastDeadline" };
/** May a student send (or resend) work now, and is it late? `dueAt` itself still counts as on time. */
export function judgeSubmit(a: { status: string; dueAt: Date | null; allowLate: boolean }, now: Date): SubmitJudgement {
  if (a.status === "CLOSED") return { ok: false, code: "closed" };
  if (a.status !== "PUBLISHED") return { ok: false, code: "notPublished" };
  const late = !!a.dueAt && now.getTime() > a.dueAt.getTime();
  if (late && !a.allowLate) return { ok: false, code: "pastDeadline" };
  return { ok: true, isLate: late };
}

/** Work can be sent again until it is graded; a returned one is sent again by design. */
export const canResubmit = (status: string | null | undefined) => !status || status === "SUBMITTED" || status === "LATE" || status === "RETURNED";

/** Status stored for a fresh (re)submission. */
export const statusForSubmit = (isLate: boolean): SubmissionStatus => (isLate ? "LATE" : "SUBMITTED");

export type DueState = "none" | "overdue" | "soon" | "later";
export const SOON_MS = 24 * 3_600_000;
export function dueState(dueAt: Date | null, now: Date): DueState {
  if (!dueAt) return "none";
  const left = dueAt.getTime() - now.getTime();
  return left < 0 ? "overdue" : left <= SOON_MS ? "soon" : "later";
}

// ---------------------------------------------------------------- score
export type ScoreResult = { ok: true; score: number } | { ok: false; code: "scoreInvalid" | "scoreTooHigh" };
/** A whole number from 0 up to the assignment's maximum. Also used on the server: the client's own check is only for comfort. */
export function validateScore(raw: unknown, maxScore: number): ScoreResult {
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0) return { ok: false, code: "scoreInvalid" };
  if (raw > maxScore) return { ok: false, code: "scoreTooHigh" };
  return { ok: true, score: raw };
}
export const percentOfMax = (score: number, max: number) => (max > 0 ? Math.round((score / max) * 100) : 0);

// ---------------------------------------------------------------- text, link
export const cleanText = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/\r\n/g, "\n").replace(/\u0000/g, "").trim().slice(0, max) : "");
/** A student's link: empty = none, otherwise http(s) only, no credentials; null = not acceptable. */
export function cleanLink(s: unknown): { ok: true; url: string | null } | { ok: false } {
  const t = typeof s === "string" ? s.trim() : "";
  if (!t) return { ok: true, url: null };
  if (t.length > HW_LIMITS.link) return { ok: false };
  const u = toSafeLink(t);
  return u ? { ok: true, url: u } : { ok: false };
}
/** A submission must carry something: text, a link or a file. */
export const hasContent = (text: string, link: string | null, files: number) => text.trim().length > 0 || !!link || files > 0;

// ---------------------------------------------------------------- what a student sees
export type StudentStatus = "TODO" | "OVERDUE" | "SUBMITTED" | "LATE" | "GRADED" | "RETURNED" | "MISSED";
/** TODO / OVERDUE (nothing sent yet; OVERDUE = past the deadline), MISSED (nothing sent and the assignment is closed), else the submission's own status. */
export function studentStatus(a: { status: string; dueAt: Date | null }, sub: { status: string } | null, now: Date): StudentStatus {
  if (sub) return (SUBMISSION_STATUS as readonly string[]).includes(sub.status) ? (sub.status as StudentStatus) : "SUBMITTED";
  if (a.status === "CLOSED") return "MISSED";
  return a.dueAt && now.getTime() > a.dueAt.getTime() ? "OVERDUE" : "TODO";
}
/** 0 needs the student's action (open it first), 1 waits for the teacher, 2 done, 3 missed. */
const rank = (s: StudentStatus) => (s === "TODO" || s === "OVERDUE" || s === "RETURNED" ? 0 : s === "SUBMITTED" || s === "LATE" ? 1 : s === "GRADED" ? 2 : 3);
/** "Deadline soonest on top": things to do first (earliest deadline first, no deadline last), then waiting, graded, missed (newest deadline first). */
export function compareForStudent(a: { status: StudentStatus; dueAt: Date | null; publishedAt: Date | null }, b: { status: StudentStatus; dueAt: Date | null; publishedAt: Date | null }): number {
  const ra = rank(a.status), rb = rank(b.status);
  if (ra !== rb) return ra - rb;
  const da = a.dueAt?.getTime() ?? null, db = b.dueAt?.getTime() ?? null;
  if (ra === 0) { if (da !== db) return da === null ? 1 : db === null ? -1 : da - db; }
  else if (da !== db) return da === null ? 1 : db === null ? -1 : db - da;
  return (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0);
}

// ---------------------------------------------------------------- the teacher's queue and stats
export type QueueState = "TO_REVIEW" | "RETURNED" | "GRADED" | "MISSING";
/** TO_REVIEW = SUBMITTED or LATE and not graded; MISSING = the student has sent nothing. */
export function queueState(sub: { status: string } | null): QueueState {
  if (!sub) return "MISSING";
  return sub.status === "GRADED" ? "GRADED" : sub.status === "RETURNED" ? "RETURNED" : "TO_REVIEW";
}
export const submitRate = (submitted: number, total: number) => (total <= 0 ? null : Math.round((Math.min(submitted, total) / total) * 100));

/** Student profile figures: how many of the published assignments they sent, and the average score in percent of the maximum. */
export function studentProgress(rows: { maxScore: number; submitted: boolean; score: number | null }[]): { total: number; submitted: number; submitRate: number | null; graded: number; averagePercent: number | null } {
  const submitted = rows.filter((r) => r.submitted).length;
  const graded = rows.filter((r) => r.score !== null);
  const avg = graded.length ? Math.round(graded.reduce((n, r) => n + percentOfMax(r.score!, r.maxScore), 0) / graded.length) : null;
  return { total: rows.length, submitted, submitRate: submitRate(submitted, rows.length), graded: graded.length, averagePercent: avg };
}

/** Only these status changes of an assignment are allowed (reopening a closed one is fine; going back to draft only without submissions, checked by the caller). */
export function canChangeStatus(from: string, to: string, submissions: number): boolean {
  if (from === to) return false;
  if (from === "DRAFT") return to === "PUBLISHED";
  if (from === "PUBLISHED") return to === "CLOSED" || (to === "DRAFT" && submissions === 0);
  if (from === "CLOSED") return to === "PUBLISHED";
  return false;
}

/** "28.12.2026 18:30" in Asia/Tashkent (UTC+5, no DST), the same in every language (used inside notification texts). */
export function fmtDue(d: Date | null): string {
  if (!d) return "";
  const t = new Date(d.getTime() + 5 * 3_600_000), p = (n: number) => String(n).padStart(2, "0");
  return `${p(t.getUTCDate())}.${p(t.getUTCMonth() + 1)}.${t.getUTCFullYear()} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`;
}

/** Date and time in Asia/Tashkent for the UI, the same "28.12.2026 18:30" in every language (month names are not reliable for Uzbek in all browsers). */
export function formatDateTime(_locale: string, d: Date | string | null): string {
  if (!d) return "";
  return fmtDue(typeof d === "string" ? new Date(d) : d);
}
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
