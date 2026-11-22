import { Megaphone, Pin } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { MarkdownView } from "@/components/learning/MarkdownView";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export interface StudentAnn { id: string; title: string; body: string; pinned: boolean; publishAt: string; expiresAt: string | null; author: string }

/** Pinned-first announcements (dashboard card with `compact`, full list on /announcements). */
export async function AnnouncementCards({ items, compact }: { items: StudentAnn[]; compact?: boolean }) {
  const [t, f] = await Promise.all([getTranslations("ann.student"), getFormatter()]);
  return (
    <ul className="space-y-3" data-testid="student-announcements">
      {items.map((a) => (
        <li key={a.id} className={cn("rounded-2xl p-4 ring-1", a.pinned ? "bg-sun/15 ring-sun/50" : "bg-surface-2 ring-line")} data-testid="student-announcement">
          <p className="flex items-center gap-2 font-display font-semibold">{a.pinned ? <Pin className="h-4 w-4 text-[#8a6100]" aria-label={t("pinned")} /> : <Megaphone className="h-4 w-4 text-primary" aria-hidden />}<span data-testid="student-announcement-title">{a.title}</span></p>
          <div className={cn("mt-1 text-sm", compact && "line-clamp-3")}><MarkdownView>{a.body}</MarkdownView></div>
          <p className="mt-2 text-xs text-muted">{a.author} · {f.dateTime(new Date(a.publishAt), { dateStyle: "medium", timeZone: "Asia/Tashkent" })}{a.expiresAt ? ` · ${t("until", { date: f.dateTime(new Date(a.expiresAt), { dateStyle: "medium", timeZone: "Asia/Tashkent" }) })}` : ""}</p>
        </li>
      ))}
      {compact && <li><Link href="/announcements" className="font-display text-sm font-semibold text-primary" data-testid="all-announcements">{t("seeAll")} →</Link></li>}
    </ul>
  );
}
