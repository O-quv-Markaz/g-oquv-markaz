"use client";

import { CloudOff, CloudUpload, Wifi } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/Button";
import { downloadSnapshot, getStatus, startAutoSync, subscribe, syncNow } from "@/lib/offline-games/sync";
import { retryRejected } from "@/lib/offline-games/queue";
import { registerOffline } from "@/lib/offline-games/register";
import { getStore } from "@/lib/offline-games/store";

const serverStatus = { online: true, pending: 0, rejected: [] as { key: string; code?: string }[], syncing: false, needLogin: false, ready: null as string | null, error: null as string | null };

/**
 * The "ready for offline" badge. On the online games pages (`prepare`) it registers the service worker, downloads the offline page and the
 * question bank / groups / students into the browser, and keeps the sync running. On the offline page it only shows the state.
 */
export function OfflineStatus({ locale, prepare = false }: { locale: string; prepare?: boolean }) {
  const t = useTranslations("games.offline");
  const s = useSyncExternalStore(subscribe, getStatus, () => serverStatus);
  useEffect(() => {
    const stop = startAutoSync();
    if (prepare && navigator.onLine) { void registerOffline(locale); void downloadSnapshot(); }
    return stop;
  }, [locale, prepare]);
  const ready = !!s.ready;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="offline-status" data-ready={ready ? "1" : "0"} data-pending={s.pending} data-online={s.online ? "1" : "0"}>
      <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-bold ${ready ? "bg-mint/25 text-deep" : "bg-sun/30 text-deep"}`} data-testid="offline-badge">
        {s.online ? <Wifi className="h-4 w-4" aria-hidden /> : <CloudOff className="h-4 w-4" aria-hidden />}
        {ready ? t("ready") : t("preparing")}
      </span>
      {!s.online && <span className="font-semibold text-muted" data-testid="offline-now">{t("offlineNow")}</span>}
      {s.pending > 0 && <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 font-bold text-primary" data-testid="offline-pending"><CloudUpload className="h-4 w-4" aria-hidden />{t("pending", { n: s.pending })}</span>}
      {s.pending > 0 && s.online && <Button type="button" variant="ghost" loading={s.syncing} onClick={() => void syncNow(true)} data-testid="offline-sync-now">{t("syncNow")}</Button>}
      {s.pending === 0 && ready && <span className="text-muted" data-testid="offline-all-sent">{t("allSent")}</span>}
      {s.error && s.pending > 0 && <span className="text-muted">{t("willRetry")}</span>}
      {s.needLogin && <a href={`/${locale}/login`} className="font-bold text-pink underline" data-testid="offline-login">{t("needLogin")}</a>}
      {s.rejected.length > 0 && (
        <span className="inline-flex items-center gap-2 text-pink" role="alert" data-testid="offline-rejected">{t("rejected", { n: s.rejected.length })}
          <Button type="button" variant="ghost" onClick={() => void retryRejected(getStore()).then(() => syncNow(true))}>{t("retry")}</Button></span>
      )}
    </div>
  );
}
