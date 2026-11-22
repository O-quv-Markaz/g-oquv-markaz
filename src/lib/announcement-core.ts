/** Announcements: validation, audience and visibility rules. Pure (no database). */
import { z } from "zod";
import { sanitizeText } from "./center-core";
import { fromTashkentLocal } from "./quiz-core";

export const AUDIENCES = ["ALL_STUDENTS", "GROUPS", "TEACHERS", "EVERYONE"] as const;
export type Audience = (typeof AUDIENCES)[number];
export const BODY_MAX = 5000;
/** Raw HTML is removed; Markdown is rendered later without raw-HTML support. */
export const sanitizeBody = (s: string) => sanitizeText(s, true);

const localDateTime = z.string().max(20).nullable().transform((s) => (s ? fromTashkentLocal(s) : null)).refine((d) => d === null || !Number.isNaN(d.getTime()), { error: "dateInvalid" });
export const announcementSchema = z.object({
  title: z.string().max(300).transform((s) => sanitizeText(s)).pipe(z.string().min(2, { error: "titleRequired" }).max(120, { error: "tooLong" })),
  body: z.string().max(BODY_MAX * 2).transform(sanitizeBody).pipe(z.string().min(1, { error: "bodyRequired" }).max(BODY_MAX, { error: "tooLong" })),
  audience: z.enum(AUDIENCES, { error: "invalid" }),
  groupIds: z.array(z.string().min(1).max(40)).max(100),
  pinned: z.boolean(),
  sendTelegram: z.boolean().optional().default(false),
  mode: z.enum(["draft", "now", "schedule"], { error: "invalid" }),
  publishAt: localDateTime, expiresAt: localDateTime,
}).superRefine((v, ctx) => {
  if (v.audience === "GROUPS" && v.groupIds.length === 0) ctx.addIssue({ code: "custom", path: ["groupIds"], message: "groupsRequired" });
  if (v.mode === "schedule" && !v.publishAt) ctx.addIssue({ code: "custom", path: ["publishAt"], message: "dateInvalid" });
  if (v.expiresAt && v.publishAt && v.expiresAt <= v.publishAt) ctx.addIssue({ code: "custom", path: ["expiresAt"], message: "endBeforeStart" });
});
export type AnnouncementInput = z.infer<typeof announcementSchema>;

export type AnnState = "draft" | "scheduled" | "live" | "expired" | "archived";
export interface AnnLike { status: string; publishAt: Date | null; expiresAt: Date | null }
export function stateOf(a: AnnLike, now: Date): AnnState {
  if (a.status === "ARCHIVED") return "archived";
  if (a.status !== "PUBLISHED") return "draft";
  if (a.expiresAt && now >= a.expiresAt) return "expired";
  if (a.publishAt && now < a.publishAt) return "scheduled";
  return "live";
}
/** Published, due and not expired: this is when students may see it and when notifications go out. */
export const isLive = (a: AnnLike, now: Date) => stateOf(a, now) === "live";

/** A student sees it when it is live and addressed to them (everybody / all students / one of their ACTIVE groups). */
export function visibleToStudent(a: AnnLike & { audience: string; groupIds: string[] }, studentGroupIds: readonly string[], now: Date): boolean {
  if (!isLive(a, now)) return false;
  if (a.audience === "ALL_STUDENTS" || a.audience === "EVERYONE") return true;
  return a.audience === "GROUPS" && a.groupIds.some((g) => studentGroupIds.includes(g));
}
export const visibleToTeacher = (a: AnnLike & { audience: string }, now: Date) => isLive(a, now) && (a.audience === "TEACHERS" || a.audience === "EVERYONE");
/** Pinned first, then newest. */
export function sortAnnouncements<T extends { pinned: boolean; publishAt: Date | null; createdAt: Date }>(list: T[]): T[] {
  return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.publishAt ?? b.createdAt).getTime() - (a.publishAt ?? a.createdAt).getTime());
}
export const chunk = <T,>(arr: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
