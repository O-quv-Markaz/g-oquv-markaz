import { getTranslations } from "next-intl/server";
import { routing } from "@/i18n/routing";
import { db } from "@/lib/db";
import { buildTemplate } from "@/lib/import-sheet";
import { can } from "@/lib/permissions";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The Excel template (admin only), in the chosen language, with the current group names to pick from. */
export async function GET(req: Request) {
  const user = await userForAction(["ADMIN"]);
  if (!user || !can(user, "import:students")) return new Response("Forbidden", { status: 403 });
  const q = new URL(req.url).searchParams.get("locale");
  const locale = (routing.locales as readonly string[]).includes(String(q)) ? String(q) : routing.defaultLocale;
  const tf = await getTranslations({ locale, namespace: "imp.file" });
  const groups = await db.group.findMany({ where: { status: { not: "ARCHIVED" } }, orderBy: { name: "asc" }, select: { name: true } });
  const buf = await buildTemplate((k, v) => tf(k as never, v as never), groups.map((g) => g.name));
  return new Response(new Uint8Array(buf), {
    headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="${tf("templateFileName")}.xlsx"`, "cache-control": "no-store" },
  });
}
