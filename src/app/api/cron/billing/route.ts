import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { ensureInvoices } from "@/lib/billing-db";
import { getNow } from "@/lib/now";

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const given = req.headers.get("x-cron-secret") ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const a = Buffer.from(given), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Generates the missing monthly invoices for everyone. Idempotent: run it daily (or more often) with the CRON_SECRET header. */
async function run(req: Request) {
  if (!process.env.CRON_SECRET) return NextResponse.json({ error: "disabled" }, { status: 503 });
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const r = await ensureInvoices(getNow(), { force: true });
  return NextResponse.json({ ok: true, ...r });
}
export const GET = run;
export const POST = run;
