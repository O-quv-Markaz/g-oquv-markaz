import { AlertCircle, CalendarClock, CheckCircle2, ClipboardList, Megaphone, MapPinOff, UserRoundX, Users, Wallet } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { AttentionItem, AttentionKey } from "@/lib/attention";
import { cn } from "@/lib/utils";

const icons: Record<AttentionKey, typeof AlertCircle> = { overdue: AlertCircle, flagged: MapPinOff, noGroup: UserRoundX, overCapacity: Users, quizzesClosing: ClipboardList, announcementsScheduled: Megaphone, payrollApproval: Wallet };

/** Counts with links. Items at zero stay visible but quiet, so it is clear they were checked. */
export async function AttentionCard({ items }: { items: AttentionItem[] }) {
  const t = await getTranslations("rep.attention");
  const open = items.filter((i) => i.count > 0);
  return (
    <section className="card p-5 sm:p-6" data-testid="attention-card">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-semibold">{t("title")}</h2>
        {open.length === 0 ? <span className="flex items-center gap-1 text-sm font-semibold text-[#058a68] dark:text-mint"><CheckCircle2 className="h-4 w-4" aria-hidden />{t("allGood")}</span> : <span className="flex items-center gap-1 text-sm font-semibold text-muted"><CalendarClock className="h-4 w-4" aria-hidden />{t("items", { n: open.length })}</span>}</div>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2" data-testid="attention-list">
        {items.map((i) => { const Icon = icons[i.key]; return (
          <li key={i.key}><Link href={i.href as never} data-testid={`attention-${i.key}`} data-count={i.count} className={cn("flex items-center gap-3 rounded-2xl px-4 py-3 ring-1 transition-colors hover:bg-primary/5", i.count > 0 ? "bg-pink/5 ring-pink/30" : "bg-surface-2 opacity-70 ring-line")}>
            <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", i.count > 0 ? "bg-pink/15 text-pink" : "bg-line text-muted")}><Icon className="h-5 w-5" aria-hidden /></span>
            <span className="min-w-0 flex-1 font-display font-semibold leading-tight">{t(i.key)}</span><span className="font-display text-2xl font-bold" data-testid="attention-count">{i.count}</span></Link></li>
        ); })}
      </ul>
    </section>
  );
}
