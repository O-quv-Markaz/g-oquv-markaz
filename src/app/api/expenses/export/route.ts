import { NextResponse } from "next/server";
import { expensesExport } from "@/lib/acc-export";
import { can } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Admin only, audited, streamed. */
export async function GET(req: Request) {
  const user = await userForAction(["ADMIN"]);
  if (!user || !can(user, "expense:manage")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (!rateLimit(`export:${user.id}`, 30, 60_000).ok) return NextResponse.json({ error: "rateLimited" }, { status: 429 });
  return expensesExport(user, new URL(req.url).searchParams);
}
