import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { routing } from "@/i18n/routing";
import { IMPORT_LIMITS, cellText, COLS } from "@/lib/import-core";
import { notImportedRows, previewImport, runImport } from "@/lib/import-db";
import { buildCredentialsFile, buildErrorsFile } from "@/lib/import-sheet";
import { can } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const noStore = { "cache-control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });
const pickLocale = (v: unknown) => ((routing.locales as readonly string[]).includes(String(v)) ? String(v) : routing.defaultLocale);

/**
 * Student import. ADMIN only (checked here and again inside the loaders with can("import:students")).
 * multipart form: file, mode = preview | import | errors, locale. The file is always re-read and re-validated on the server; nothing the browser says about it is trusted.
 */
export async function POST(req: Request) {
  const user = await userForAction(["ADMIN"]);
  if (!user || !can(user, "import:students")) return json({ ok: false, code: "forbidden" }, 403);
  if (!rateLimit(`import:${user.id}`, 20, 60_000).ok) return json({ ok: false, code: "rateLimited" }, 429);
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > IMPORT_LIMITS.bytes + 64 * 1024) return json({ ok: false, code: "tooBig" }, 413);

  let form: FormData;
  try { form = await req.formData(); } catch { return json({ ok: false, code: "badFile" }, 400); }
  const file = form.get("file");
  if (!(file instanceof File)) return json({ ok: false, code: "empty" }, 400);
  if (file.size > IMPORT_LIMITS.bytes) return json({ ok: false, code: "tooBig" }, 413);
  const mode = String(form.get("mode") ?? "preview");
  const locale = pickLocale(form.get("locale"));
  const bytes = new Uint8Array(await file.arrayBuffer());
  const name = file.name.replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 120);

  if (mode === "preview") {
    const r = await previewImport(user, name, bytes);
    return json(r, r.ok ? 200 : 400);
  }
  const tf = await getTranslations({ locale, namespace: "imp.file" });
  const tr = await getTranslations({ locale, namespace: "imp.reason" });
  const l = (k: string, v?: Record<string, string | number>) => tf(k as never, v as never);
  const reason = (codes: string[]) => codes.map((c) => tr(c as never)).join("; ");

  if (mode === "errors") {
    const r = await notImportedRows(user, name, bytes);
    if (!r.ok) return json(r, 400);
    // the original cell values, in the original column order
    const rowsByNo = new Map(r.file.rows.map((x) => [x.rowNo, x.cells] as const));
    const order = COLS.filter((c) => r.file.headers.index[c] !== undefined).sort((a, b) => r.file.headers.index[a]! - r.file.headers.index[b]!);
    const headerRow = order.map((c) => r.headerRow[r.file.headers.index[c]!] ?? c);
    const buf = await buildErrorsFile(l, headerRow, r.rows.map((x) => ({
      rowNo: x.rowNo, cells: order.map((c) => cellText(rowsByNo.get(x.rowNo)?.[c])), status: tr(x.status === "DUPLICATE" ? "statusDuplicate" : "statusError"), reason: reason(x.errors),
    })));
    return new Response(new Uint8Array(buf), { headers: { "content-type": XLSX, "content-disposition": `attachment; filename="${l("errorsFileName")}.xlsx"`, ...noStore } });
  }

  if (mode === "import") {
    const r = await runImport(user, name, bytes);
    if (!r.ok) return json(r, 400);
    const cred = await buildCredentialsFile(l, r.students.map((s) => ({
      name: s.name, phone: s.phone, group: s.group, password: s.password, parentName: s.parentName, parentPhone: s.parentPhone,
      parentPassword: s.parentPhone ? s.parentPassword || l("existingAccount") : "", warnings: s.warnings.map((w) => tr(w as never)).join("; "),
    })));
    const { students: _students, ...summary } = r;
    void _students;
    return json({ ...summary, credentials: { fileName: `${l("credFileName")}.xlsx`, base64: cred.toString("base64") } });
  }
  return json({ ok: false, code: "badRequest" }, 400);
}
