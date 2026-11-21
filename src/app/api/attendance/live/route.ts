import { NextResponse } from "next/server";
import { getBoard } from "@/lib/attendance-views";
import { getNow } from "@/lib/now";
import { userForAction } from "@/lib/session";

/** Today's lessons with live counters. Teachers only get their own groups. Polled every few seconds. */
export async function GET() {
  const user = await userForAction(["ADMIN", "TEACHER"]);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await getBoard(user, getNow()), { headers: { "Cache-Control": "no-store" } });
}
