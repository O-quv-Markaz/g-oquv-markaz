import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { auditRowsForExport } from "@/lib/audit-db";
import { getCenterProfile } from "@/lib/center-profile";
import { EXPORT_ROW_LIMIT } from "@/lib/export-core";
import { localizer, safeLocale } from "@/lib/export-scope";
import { csvResponse } from "@/lib/export-stream";
import { can } from "@/lib/permissions";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** CSV of the audit log (admin only, with the same filters as the screen). The export itself is audited. */
export async function GET(req: Request) {
  const user = await userForAction(["ADMIN"]);
  if (!user || !can(user, "audit:read")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const p = new URL(req.url).searchParams;
  const f = { actor: p.get("actor") || undefined, action: p.get("action") || undefined, entityType: p.get("entityType") || undefined, from: p.get("from") || undefined, to: p.get("to") || undefined, q: p.get("q") || undefined };
  const [{ rows, truncated }, L, center] = await Promise.all([auditRowsForExport(f, EXPORT_ROW_LIMIT), localizer(safeLocale(p.get("locale"))), getCenterProfile()]);
  await audit({ actorId: user.id, action: "export.audit", entityType: "Export", entityId: "audit", metadata: { format: "csv", filters: f, rows: rows.length, truncated } });
  const sheet = { name: "Audit", columns: [{ key: "at", header: L.t("audit.cols.at"), type: "datetime" as const }, { key: "actor", header: L.t("audit.cols.actor") }, { key: "action", header: L.t("audit.cols.action") }, { key: "entityType", header: L.t("audit.cols.entityType") }, { key: "entityId", header: L.t("audit.cols.entityId") }, { key: "details", header: L.t("audit.cols.details") }], rows };
  return csvResponse(`${center.name}-audit-${new Date().toISOString().slice(0, 10)}.csv`.replace(/[^\p{L}\p{N}._-]+/gu, "_"), [sheet]);
}
