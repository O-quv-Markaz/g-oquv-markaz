"use client";

import { motion } from "framer-motion";
import { ArrowUp, EyeOff, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { EmptyState } from "@/components/admin/common";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { AnimatedNumber } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import type { BoardResult, BoardRow } from "@/lib/leaderboard";
import { cn } from "@/lib/utils";
import { Medal } from "./Medal";

const PERIODS = ["week", "month", "all"] as const;

export function LeaderboardView({ board, basePath, canCenter, myPrivate }: { board: BoardResult; basePath: string; canCenter: boolean; myPrivate?: boolean }) {
  const t = useTranslations("lb");
  const href = (over: Record<string, string>) => {
    const q = new URLSearchParams({ period: board.period, scope: board.scope, ...(board.groupId ? { group: board.groupId } : {}), ...over });
    if (over.scope === "center") q.delete("group");
    return `${basePath}?${q.toString()}` as never;
  };
  const tab = (active: boolean) => cn("rounded-2xl px-4 py-2 font-display font-semibold transition-colors", active ? "bg-primary text-white shadow-clay" : "bg-surface text-muted hover:text-ink");
  const [first, second, third] = board.top;
  const order = [second, first, third] as (BoardRow | undefined)[]; // podium: 2nd, 1st, 3rd
  const rest = board.top.slice(3);

  return (
    <div className="space-y-6" data-testid="leaderboard">
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label={t("period")}>
        {PERIODS.map((p) => <Link key={p} role="tab" aria-selected={board.period === p} href={href({ period: p })} className={tab(board.period === p)} data-testid={`period-${p}`}>{t(`period_${p}`)}</Link>)}
        <span className="mx-1 hidden h-6 w-px bg-line sm:block" />
        {board.groups.length > 0 && <Link role="tab" aria-selected={board.scope === "group"} href={href({ scope: "group" })} className={tab(board.scope === "group")} data-testid="scope-group">{t("scope_group")}</Link>}
        {canCenter && <Link role="tab" aria-selected={board.scope === "center"} href={href({ scope: "center" })} className={tab(board.scope === "center")} data-testid="scope-center">{t("scope_center")}</Link>}
        {board.scope === "group" && board.groups.length > 1 && (
          <nav className="flex flex-wrap gap-2" aria-label={t("groups")}>
            {board.groups.map((g) => <Link key={g.id} href={href({ group: g.id })} className={cn("rounded-2xl px-3 py-2 text-sm font-semibold", g.id === board.groupId ? "bg-mint/25 text-[#058a68] ring-1 ring-mint dark:text-mint" : "bg-surface text-muted")} data-testid="group-pick">{g.name}</Link>)}
          </nav>
        )}
      </div>

      {myPrivate && <p className="flex items-center gap-2 rounded-2xl bg-sun/20 px-4 py-3 text-sm font-semibold text-[#8a6100] ring-1 ring-sun/50 dark:text-sun" data-testid="private-note"><EyeOff className="h-4 w-4 shrink-0" />{t("privateNote")}</p>}

      {board.top.length === 0 ? (
        <EmptyState title={board.groups.length === 0 && board.scope === "group" ? t("noGroup") : t("empty")} text={t("emptyText")} />
      ) : (
        <>
          <div className="grid grid-cols-3 items-end gap-2 sm:gap-6" data-testid="podium">
            {order.map((r, i) => {
              const place = ([2, 1, 3] as const)[i]!;
              if (!r) return <div key={i} />;
              return (
                <motion.div key={r.userId} initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 * place, type: "spring", stiffness: 200, damping: 18 }}
                  className="flex flex-col items-center text-center" data-testid={`podium-${place}`}>
                  <motion.div whileHover={{ rotateY: 18, scale: 1.08 }} animate={place === 1 ? { y: [0, -6, 0] } : undefined} transition={place === 1 ? { repeat: Infinity, duration: 3 } : undefined} style={{ perspective: 600 }}>
                    <Medal place={place} size={place === 1 ? 84 : 64} />
                  </motion.div>
                  <UserAvatar name={r.name} url={r.avatarUrl} size={place === 1 ? 64 : 52} />
                  <p className={cn("mt-1 max-w-full truncate font-display font-semibold", r.you && "text-primary")} data-testid="podium-name">{r.name}</p>
                  <p className="text-xs text-muted">{t("level")} {r.level}</p>
                  <div className={cn("mt-2 grid w-full place-items-center rounded-t-3xl bg-gradient-to-b font-display text-xl font-bold shadow-soft", place === 1 ? "h-28 from-sun/60 to-sun/20" : place === 2 ? "h-20 from-primary/30 to-primary/10" : "h-14 from-pink/30 to-pink/10")}>
                    <span><AnimatedNumber value={r.xp} /> <span className="text-xs font-semibold text-muted">XP</span></span>
                  </div>
                </motion.div>
              );
            })}
          </div>

          {rest.length > 0 && (
            <ol className="space-y-2" data-testid="board-list" start={4}>
              {rest.map((r, i) => <Row key={r.userId} r={r} i={i} />)}
            </ol>
          )}
        </>
      )}

      {board.me && (
        <div className="sticky bottom-24 z-10 lg:bottom-2" data-testid="you-row">
          <div className="flex flex-wrap items-center gap-3 rounded-3xl bg-primary px-4 py-3 text-white shadow-lift">
            <span className="font-display text-xl font-bold" data-testid="you-rank">#{board.me.rank}</span>
            <UserAvatar name={board.me.name} url={board.me.avatarUrl} size={40} />
            <span className="min-w-0 flex-1"><span className="block truncate font-display font-semibold" data-testid="you-name">{t("you")} · {board.me.name}</span>
              <span className="block text-sm text-white/80">{board.me.gapToNext === null ? t("leading") : t("gap", { n: board.me.gapToNext, name: board.me.nextName ?? "" })}</span></span>
            <span className="flex items-center gap-1 font-display text-lg font-bold"><ArrowUp className="h-4 w-4" aria-hidden />{board.me.xp} XP</span>
          </div>
        </div>
      )}
      <p className="flex items-center gap-2 text-sm text-muted"><Users className="h-4 w-4" aria-hidden />{t("count", { n: board.total })}{board.fullNames ? ` · ${t("staffNames")}` : ""}</p>
    </div>
  );
}

function Row({ r, i }: { r: BoardRow; i: number }) {
  const t = useTranslations("lb");
  return (
    <motion.li initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i, 10) * 0.03 }}
      className={cn("card flex items-center gap-3 p-3", r.you && "ring-2 ring-primary")} data-testid="board-row" data-user={r.userId}>
      <span className="w-9 text-center font-display text-lg font-bold text-muted">{r.rank}</span>
      <UserAvatar name={r.name} url={r.avatarUrl} size={40} />
      <span className="min-w-0 flex-1"><span className="block truncate font-display font-semibold" data-testid="row-name">{r.name}{r.you && <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-xs text-white">{t("you")}</span>}</span><span className="block text-xs text-muted">{t("level")} {r.level}</span></span>
      <span className="font-display font-bold">{r.xp} <span className="text-xs font-semibold text-muted">XP</span></span>
    </motion.li>
  );
}
