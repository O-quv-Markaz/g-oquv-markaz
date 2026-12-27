import { getTranslations } from "next-intl/server";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { Link } from "@/i18n/navigation";
import type { ChildCard } from "@/lib/parent-db";
import { cn } from "@/lib/utils";

export const CHILD_TABS = ["overview", "schedule", "attendance", "homework", "progress", "payments", "announcements"] as const;
export type ChildTab = (typeof CHILD_TABS)[number];
export const isChildTab = (v: unknown): v is ChildTab => typeof v === "string" && (CHILD_TABS as readonly string[]).includes(v);

/** Easy switching between the children (one tap, keeps the current tab) and the section tabs of the chosen child. Plain links: read-only. */
export async function ChildNav({ kids, current, tab }: { kids: ChildCard[]; current: string; tab: ChildTab }) {
  const t = await getTranslations("par.tabs");
  return (
    <div className="space-y-3">
      {kids.length > 1 && (
        <nav aria-label="children" className="flex gap-2 overflow-x-auto pb-1" data-testid="child-switcher">
          {kids.map((c) => (
            <Link key={c.id} href={`/parent/${c.id}?tab=${tab}` as never} aria-current={c.id === current ? "page" : undefined} data-testid={`child-${c.id}`}
              className={cn("flex min-h-11 shrink-0 items-center gap-2 rounded-2xl py-1.5 pl-1.5 pr-4 font-display text-sm font-semibold ring-1 transition-colors", c.id === current ? "bg-primary text-white ring-primary" : "bg-surface ring-line hover:bg-primary/10")}>
              <UserAvatar name={c.fullName} url={c.avatarUrl} size={30} />{c.fullName.split(" ")[0]}
            </Link>
          ))}
        </nav>
      )}
      <nav aria-label="sections" className="flex gap-2 overflow-x-auto pb-1" data-testid="child-tabs">
        {CHILD_TABS.map((k) => (
          <Link key={k} href={`/parent/${current}?tab=${k}` as never} aria-current={k === tab ? "page" : undefined} data-testid={`ptab-${k}`}
            className={cn("min-h-11 shrink-0 rounded-2xl px-4 py-2.5 font-display text-sm font-semibold ring-1 transition-colors", k === tab ? "bg-primary text-white ring-primary" : "bg-surface-2 ring-line hover:bg-primary/10")}>
            {t(k)}
          </Link>
        ))}
      </nav>
    </div>
  );
}
