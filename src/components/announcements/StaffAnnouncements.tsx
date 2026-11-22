"use client";

import { Archive, Megaphone, Pencil, Pin, Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { deleteAnnouncementAction, setAnnouncementStatusAction } from "@/app/actions/announcements";
import { ConfirmDialog, EmptyState, PageHeader } from "@/components/admin/common";
import { MarkdownView } from "@/components/learning/MarkdownView";
import { Button } from "@/components/ui/Button";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export interface StaffAnn { id: string; title: string; audience: string; groups: string[]; pinned: boolean; state: string; publishAt: string | null; expiresAt: string | null; author: string; mine: boolean; read: number; total: number }
const tone: Record<string, string> = { live: "bg-mint/20 text-[#058a68] dark:text-mint", scheduled: "bg-primary/15 text-primary", draft: "bg-sun/30 text-[#8a6100] dark:text-sun", expired: "bg-line text-muted", archived: "bg-line text-muted" };

export function StaffAnnouncements({ rows, inbox }: { rows: StaffAnn[]; inbox: { id: string; title: string; body: string; author: string }[] }) {
  const t = useTranslations("ann");
  const locale = useLocale();
  const router = useRouter();
  const [del, setDel] = useState<StaffAnn | null>(null);
  const fmt = (iso: string | null) => (iso ? new Intl.DateTimeFormat(locale === "uz" ? "uz-Latn-UZ" : locale === "ru" ? "ru-RU" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tashkent" }).format(new Date(iso)) : null);
  const add = <Link href="/admin/announcements/new" data-testid="add-announcement"><Button type="button"><Plus className="h-5 w-5" />{t("add")}</Button></Link>;
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} actions={add} />
      {inbox.length > 0 && <section className="mb-5 space-y-2" data-testid="teacher-inbox"><h2 className="font-display text-lg font-semibold">{t("forYou")}</h2>{inbox.map((a) => <div key={a.id} className="card p-4"><p className="font-display font-semibold">{a.title}</p><div className="text-sm"><MarkdownView>{a.body}</MarkdownView></div><p className="mt-1 text-xs text-muted">{a.author}</p></div>)}</section>}
      {rows.length === 0 ? <EmptyState title={t("empty")} text={t("emptyText")} action={add} mood="happy" /> : (
        <ul className="space-y-3" data-testid="announcement-list">{rows.map((a) => (
          <li key={a.id} className="card flex flex-wrap items-start gap-3 p-4" data-testid="announcement-row">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary"><Megaphone className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 font-display font-semibold"><span data-testid="announcement-title">{a.title}</span>{a.pinned && <Pin className="h-4 w-4 text-primary" aria-label={t("pinned")} />}<span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", tone[a.state])} data-testid="announcement-state">{t(`state_${a.state}` as never)}</span></p>
              <p className="mt-1 text-sm text-muted">{t(`aud_${a.audience}` as never)}{a.groups.length > 0 ? `: ${a.groups.join(", ")}` : ""}{!a.mine ? ` · ${a.author}` : ""}</p>
              <p className="text-xs text-muted">{a.publishAt && a.state === "scheduled" ? t("publishesAt", { when: fmt(a.publishAt) ?? "" }) : a.expiresAt ? t("expiresOn", { when: fmt(a.expiresAt) ?? "" }) : ""}</p>
              {a.total > 0 && <p className="mt-1 text-sm font-semibold" data-testid="read-by">{t("readBy", { read: a.read, total: a.total })}</p>}
            </div>
            {a.mine && <div className="flex gap-1">
              <Link href={`/admin/announcements/${a.id}` as never} aria-label={t("edit")} data-testid="edit-announcement" className="grid h-9 w-9 place-items-center rounded-xl text-primary hover:bg-primary/10"><Pencil className="h-4 w-4" /></Link>
              {a.state !== "archived" && <button type="button" aria-label={t("archive")} data-testid="archive-announcement" onClick={async () => { const r = await setAnnouncementStatusAction(a.id, "ARCHIVED"); if (r.ok) { toast.success(t("archived")); router.refresh(); } }} className="grid h-9 w-9 place-items-center rounded-xl hover:bg-surface-2"><Archive className="h-4 w-4" /></button>}
              <button type="button" aria-label={t("delete")} data-testid="delete-announcement" onClick={() => setDel(a)} className="grid h-9 w-9 place-items-center rounded-xl text-pink hover:bg-pink/10"><Trash2 className="h-4 w-4" /></button></div>}
          </li>))}</ul>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-2 text-sm text-muted">{(["telegram", "attachments", "news"] as const).map((k) => <span key={k} aria-disabled className="flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 shadow-soft">{t(`soon_${k}`)} <ComingSoon className="!px-2 !py-0 !text-[10px]" /></span>)}</div>
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} title={t("deleteTitle")} text={t("deleteText")} confirmLabel={t("delete")} danger
        onConfirm={async () => { if (del) { const r = await deleteAnnouncementAction(del.id); if (r.ok) { toast.success(t("deleted")); router.refresh(); } } setDel(null); }} />
    </>
  );
}
