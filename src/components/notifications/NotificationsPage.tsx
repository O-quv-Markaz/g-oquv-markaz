import { getLocale, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { db } from "@/lib/db";
import { renderNotification } from "@/lib/notifications-core";
import type { CurrentUser } from "@/lib/session";
import { NotificationsList } from "./NotificationsList";

/** The signed-in user's OWN notifications (userId comes from the session, never from the URL). */
export async function NotificationsPage({ user, hrefPrefix }: { user: CurrentUser; hrefPrefix: string }) {
  const [t, locale] = await Promise.all([getTranslations("notif"), getLocale()]);
  const rows = await db.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 50 });
  const initial = rows.map((n) => ({ id: n.id, ...renderNotification(n.type, n.payload, locale), read: !!n.readAt, createdAt: n.createdAt.toISOString() }));
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title={t("pageTitle")} subtitle={t("pageSub")} />
      <NotificationsList initial={initial} hrefPrefix={hrefPrefix} />
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted">{t("push")} <ComingSoon /></p>
    </div>
  );
}
