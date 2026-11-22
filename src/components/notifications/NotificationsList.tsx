"use client";

import { Bell, CheckCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { markAllNotificationsReadAction, markNotificationReadAction } from "@/app/actions/notifications";
import { EmptyState } from "@/components/admin/common";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export interface NotificationRow { id: string; title: string; body: string; href: string; read: boolean; createdAt: string }

export function NotificationsList({ initial, hrefPrefix }: { initial: NotificationRow[]; hrefPrefix: string }) {
  const t = useTranslations("notif");
  const locale = useLocale();
  const router = useRouter();
  const [rows, setRows] = useState(initial);
  const [, start] = useTransition();
  const unread = rows.filter((r) => !r.read).length;
  const fmt = new Intl.DateTimeFormat(locale === "uz" ? "uz-Latn-UZ" : locale === "ru" ? "ru-RU" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tashkent" });

  if (rows.length === 0) return <EmptyState title={t("empty")} />;
  return (
    <div className="space-y-3" data-testid="notifications-list">
      <div className="flex justify-end">
        <button type="button" disabled={!unread} data-testid="page-mark-all" onClick={() => start(async () => { setRows((r) => r.map((x) => ({ ...x, read: true }))); await markAllNotificationsReadAction(); router.refresh(); })}
          className="flex items-center gap-2 rounded-2xl bg-surface px-4 py-2 font-display font-semibold shadow-soft disabled:opacity-50"><CheckCheck className="h-4 w-4" />{t("markAll")}</button>
      </div>
      <ul className="space-y-2">
        {rows.map((n) => (
          <li key={n.id}>
            <Link href={`${hrefPrefix}${n.href}` as never} data-testid="notification-row" onClick={() => { if (!n.read) { setRows((r) => r.map((x) => (x.id === n.id ? { ...x, read: true } : x))); void markNotificationReadAction(n.id).then(() => router.refresh()); } }}
              className={cn("card flex items-start gap-4 p-4 transition-shadow hover:shadow-lift", !n.read && "ring-2 ring-primary/30")}>
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary"><Bell className="h-5 w-5" /></span>
              <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2 font-display font-semibold">{n.title}{!n.read && <span className="rounded-full bg-pink px-2 py-0.5 text-xs text-white">{t("unread")}</span>}</span>
                <span className="block text-muted">{n.body}</span><span className="mt-1 block text-xs text-muted">{fmt.format(new Date(n.createdAt))}</span></span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
