import { getLocale, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { Link } from "@/i18n/navigation";
import { db } from "@/lib/db";
import { renderNotification } from "@/lib/notifications-core";
import type { CurrentUser } from "@/lib/session";
import { NotificationsList } from "./NotificationsList";

/** The signed-in user's OWN notifications (userId comes from the session, never from the URL). */
export async function NotificationsPage({ user, hrefPrefix, settingsHref }: { user: CurrentUser; hrefPrefix: string; settingsHref?: string }) {
  const [t, locale] = await Promise.all([getTranslations("notif"), getLocale()]);
  const rows = await db.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 50 });
  const initial = rows.map((n) => ({ id: n.id, ...renderNotification(n.type, n.payload, locale), read: !!n.readAt, createdAt: n.createdAt.toISOString() }));
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title={t("pageTitle")} subtitle={t("pageSub")} actions={<Link href={(settingsHref ?? `${hrefPrefix}/notifications/settings`) as never} className="rounded-2xl bg-surface px-4 py-2 font-display font-semibold text-primary shadow-soft hover:shadow-lift" data-testid="prefs-open">{(await getTranslations("tg.prefs"))("open")}</Link>} />
      <NotificationsList initial={initial} hrefPrefix={hrefPrefix} />
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted">{t("push")} <ComingSoon /></p>
    </div>
  );
}
