"use client";

import { motion } from "framer-motion";
import { Bell, CheckCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { markAllNotificationsReadAction, markNotificationReadAction } from "@/app/actions/notifications";
import { Link, useRouter } from "@/i18n/navigation";
import { XP_EVENT } from "@/lib/xp-client";
import { cn } from "@/lib/utils";

interface Item { id: string; type: string; title: string; body: string; href: string; read: boolean; createdAt: string }
const POLL_MS = 60_000;

export function NotificationBell({ initialUnread, role }: { initialUnread: number; role: "STUDENT" | "TEACHER" | "ADMIN" | "PARENT" }) {
  const t = useTranslations("notif");
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(initialUnread);
  const [items, setItems] = useState<Item[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const allHref = role === "STUDENT" ? "/notifications" : role === "PARENT" ? "/parent/notifications" : "/admin/notifications";

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/notifications?locale=${locale}&limit=8`, { cache: "no-store" });
      if (!r.ok) return;
      const j = (await r.json()) as { unread: number; items: Item[] };
      setUnread(j.unread); setItems(j.items);
    } catch { /* offline: keep what we have */ }
  }, [locale]);

  // poll every 60 s, only while the tab is visible; refresh when it becomes visible again and right after XP is awarded
  useEffect(() => {
    void load();
    const tick = () => { if (document.visibilityState === "visible") void load(); };
    const id = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener(XP_EVENT, tick);
    return () => { window.clearInterval(id); document.removeEventListener("visibilitychange", tick); window.removeEventListener(XP_EVENT, tick); };
  }, [load]);
  useEffect(() => setUnread(initialUnread), [initialUnread]);
  useEffect(() => {
    if (!open) return;
    void load();
    const close = (e: MouseEvent | KeyboardEvent) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open, load]);

  async function readOne(n: Item) {
    setOpen(false);
    if (!n.read) { setItems((l) => l?.map((x) => (x.id === n.id ? { ...x, read: true } : x)) ?? l); setUnread((u) => Math.max(0, u - 1)); await markNotificationReadAction(n.id); }
    router.push((role === "STUDENT" || role === "PARENT" ? n.href : `/admin${n.href}`) as never);
  }
  async function readAll() {
    setItems((l) => l?.map((x) => ({ ...x, read: true })) ?? l); setUnread(0);
    await markAllNotificationsReadAction();
  }

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={open} aria-label={unread ? t("bellUnread", { n: unread }) : t("bell")} data-testid="bell"
        className="relative grid h-11 w-11 place-items-center rounded-2xl bg-surface shadow-soft hover:shadow-lift">
        <Bell className="h-5 w-5" />
        {unread > 0 && <span data-testid="bell-badge" className="absolute -right-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full bg-pink px-1 text-[11px] font-bold leading-none text-white">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <motion.div role="dialog" aria-label={t("title")} data-testid="bell-menu" initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }}
          className="absolute right-0 top-full z-50 mt-2 w-[min(22rem,calc(100vw-1.5rem))] rounded-3xl bg-surface p-3 shadow-lift ring-1 ring-line">
          <div className="flex items-center justify-between px-2 pb-2">
            <p className="font-display font-semibold">{t("title")}</p>
            <button type="button" onClick={readAll} disabled={!unread} className="flex items-center gap-1 text-sm font-semibold text-primary disabled:text-muted" data-testid="mark-all-read"><CheckCheck className="h-4 w-4" />{t("markAll")}</button>
          </div>
          <div className="max-h-80 space-y-1 overflow-y-auto">
            {items === null && [0, 1].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-surface-2" />)}
            {items?.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted">{t("empty")}</p>}
            {items?.map((n) => (
              <button key={n.id} type="button" onClick={() => void readOne(n)} data-testid="bell-item"
                className={cn("flex w-full items-start gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-surface-2", !n.read && "bg-primary/5")}>
                <span className={cn("mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-pink")} aria-hidden />
                <span className="min-w-0"><span className="block font-display text-sm font-semibold">{n.title}</span><span className="block text-sm text-muted">{n.body}</span></span>
              </button>
            ))}
          </div>
          <Link href={allHref as never} onClick={() => setOpen(false)} className="mt-2 block rounded-2xl px-3 py-2 text-center text-sm font-semibold text-primary hover:bg-surface-2" data-testid="bell-all">{t("viewAll")}</Link>
        </motion.div>
      )}
    </div>
  );
}
