import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { finalizeRecent } from "@/lib/attendance-db";
import { db } from "@/lib/db";
import { publishDue } from "@/lib/announcement-db";
import { expireChallenges } from "@/lib/duel-db";
import { getNow } from "@/lib/now";
import { runJobs } from "@/lib/jobs";

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const given = req.headers.get("x-cron-secret") ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const a = Buffer.from(given), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Finalizes lessons whose windows have passed (absences, missing check-outs). Idempotent; call it every few minutes
 * from an external scheduler with the CRON_SECRET header. `?days=N` looks back N days (default 3, max 31).
 */
async function run(req: Request) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "disabled" }, { status: 503 });
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const days = Math.min(31, Math.max(1, Number(new URL(req.url).searchParams.get("days")) || 3));
  const groups = await db.group.findMany({ where: { status: "ACTIVE" }, select: { id: true } });
  const r = await finalizeRecent(groups.map((g) => g.id), getNow(), days, false);
  const expiredDuels = await expireChallenges(getNow()); // unplayed duels older than 24 h
  const announcementsNotified = await publishDue(getNow()); // scheduled announcements that became due
  const jobs = await runJobs(getNow()); // warnings (absence, low attendance, payments) and the Telegram outbox
  return NextResponse.json({ ok: true, groups: groups.length, ...r, expiredDuels, announcementsNotified, jobs });
}
export const GET = run;
export const POST = run;
