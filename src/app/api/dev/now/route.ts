import { NextResponse } from "next/server";
import { fakeNowAllowed, getNow, setFakeNow } from "@/lib/now";

/** DEV ONLY: freeze the server clock to simulate lesson times. Does not exist in production. */
export async function GET() {
  if (!fakeNowAllowed()) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ now: getNow().toISOString() });
}
export async function POST(req: Request) {
  if (!fakeNowAllowed()) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { iso } = (await req.json().catch(() => ({}))) as { iso?: string | null };
  if (iso === null || iso === undefined) setFakeNow(null);
  else {
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return NextResponse.json({ error: "bad iso" }, { status: 400 });
    setFakeNow(t);
  }
  return NextResponse.json({ now: getNow().toISOString() });
}
