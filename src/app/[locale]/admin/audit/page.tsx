import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { AuditView } from "@/components/audit/AuditView";
import { auditOptions, listAudit } from "@/lib/audit-db";
import { requireUser } from "@/lib/session";

export default async function AuditPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "audit:read", locale); // admin only
  const sp = await searchParams;
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const f = { actor: sp.actor, action: sp.action, entityType: sp.entityType, from: sp.from, to: sp.to, q: sp.q };
  const [list, options] = await Promise.all([listAudit({ ...f, page }), auditOptions()]);
  return <AuditView rows={list.rows} total={list.total} page={list.page} pages={list.pages} options={options} filtered={Object.values(f).some(Boolean)} from={sp.from ?? ""} to={sp.to ?? ""} />;
}
