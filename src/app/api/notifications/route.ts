import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { renderNotification, safeLang } from "@/lib/notifications-core";
import { can } from "@/lib/permissions";
import { userForAction } from "@/lib/session";

export const dynamic = "force-dynamic";

/** The signed-in user's OWN latest notifications (never anybody else's) and the unread count. Polled every 60 s while the tab is visible. */
export async function GET(req: Request) {
  const user = await userForAction();
  if (!user || !can(user, "notification:own", { id: user.id })) return NextResponse.json({ ok: false }, { status: 401 });
  const url = new URL(req.url);
  const lang = safeLang(url.searchParams.get("locale") ?? user.preferredLocale);
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit")) || 8));
  const [rows, unread] = await Promise.all([
    db.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: limit }),
    db.notification.count({ where: { userId: user.id, readAt: null } }),
  ]);
  const items = rows.map((n) => ({ id: n.id, type: n.type, ...renderNotification(n.type, n.payload, lang), read: !!n.readAt, createdAt: n.createdAt.toISOString() }));
  return NextResponse.json({ ok: true, unread, items }, { headers: { "cache-control": "no-store" } });
}
