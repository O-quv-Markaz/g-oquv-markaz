import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { MessageLog } from "@/components/telegram/MessageLog";
import { db } from "@/lib/db";
import { listOutbox } from "@/lib/outbox";
import { requireUser } from "@/lib/session";

export default async function MessageLogPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "messages:read", locale);
  const sp = await searchParams, page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const [list, failed] = await Promise.all([listOutbox(user, { status: sp.status, q: sp.q, page }), db.outbox.count({ where: { status: "FAILED" } })]);
  if (!list) return null;
  return <MessageLog rows={list.rows} total={list.total} page={list.page} pages={list.pages} filtered={!!(sp.status || sp.q)} failed={failed} />;
}
