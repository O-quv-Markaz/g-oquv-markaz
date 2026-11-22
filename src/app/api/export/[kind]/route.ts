import { NextResponse } from "next/server";
import { auditExport } from "@/lib/export-scope";
import { csvResponse, xlsxResponse } from "@/lib/export-stream";
import { LIST_KINDS, buildListExport, type ListKind } from "@/lib/list-export";
import { rateLimit } from "@/lib/rate-limit";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Excel / CSV of a list (students, payments, debtors, attendance sheet, teachers) with the same scope as the screen. Audited. */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const user = await userForAction(["ADMIN", "TEACHER"]);
  const { kind } = await params;
  if (!user || !LIST_KINDS.includes(kind as ListKind)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (!rateLimit(`export:${user.id}`, 30, 60_000).ok) return NextResponse.json({ error: "rateLimited" }, { status: 429 });
  const p = new URL(req.url).searchParams;
  const format = p.get("format") === "csv" ? "csv" : "xlsx";
  const out = await buildListExport(user, kind as ListKind, p);
  if (!out) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  await auditExport(user, kind, format, { ...out.filters, truncated: out.truncated }, out.rows, out.phones);
  const name = `${out.filename.replace(/[^\p{L}\p{N}._-]+/gu, "_")}.${format}`;
  return format === "csv" ? csvResponse(name, out.sheets) : xlsxResponse(name, out.sheets, { title: kind, creator: "Export" });
}
