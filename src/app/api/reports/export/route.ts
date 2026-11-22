import { NextResponse } from "next/server";
import { auditExport } from "@/lib/export-scope";
import { reportExport } from "@/lib/export-scope";
import { csvResponse, xlsxResponse } from "@/lib/export-stream";
import { rateLimit } from "@/lib/rate-limit";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Excel / CSV of one report. Same authorization and scope as the screen (finance: admin only; a teacher: own groups only). */
export async function GET(req: Request) {
  const user = await userForAction(["ADMIN", "TEACHER"]);
  if (!user) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (!rateLimit(`export:${user.id}`, 30, 60_000).ok) return NextResponse.json({ error: "rateLimited" }, { status: 429 });
  const p = new URL(req.url).searchParams;
  const format = p.get("format") === "csv" ? "csv" : "xlsx";
  const out = await reportExport(user, p);
  if (!out) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (out.personal) await auditExport(user, `report.${p.get("report")}`, format, out.filters, out.rows, false);
  const name = `${out.filename.replace(/[^\p{L}\p{N}._-]+/gu, "_")}.${format}`;
  return format === "csv" ? csvResponse(name, out.sheets) : xlsxResponse(name, out.sheets, { title: out.title, creator: "Reports" });
}
