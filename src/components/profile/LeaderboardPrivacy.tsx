"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setLeaderboardVisibleAction } from "@/app/actions/profile";
import { cn } from "@/lib/utils";

/** "Show me on leaderboards" (default on). Off: other students no longer see you, you still see your own private rank. */
export function LeaderboardPrivacy({ initial }: { initial: boolean }) {
  const t = useTranslations("profile.privacy");
  const [on, setOn] = useState(initial);
  const [pending, start] = useTransition();
  return (
    <section className="card p-6">
      <h2 className="text-xl font-semibold">{t("title")}</h2>
      <div className="mt-3 flex items-start justify-between gap-4">
        <div className="min-w-0"><p className="font-display font-semibold">{t("label")}</p><p className="text-muted">{on ? t("onText") : t("offText")}</p></div>
        <button type="button" role="switch" aria-checked={on} aria-label={t("label")} disabled={pending} data-testid="lb-switch"
          onClick={() => { const next = !on; setOn(next); start(async () => { const r = await setLeaderboardVisibleAction(next); if (!r.ok) { setOn(!next); toast.error(t("error")); } else toast.success(next ? t("savedOn") : t("savedOff")); }); }}
          className={cn("relative h-8 w-14 shrink-0 rounded-full transition-colors focus-visible:outline focus-visible:outline-4 focus-visible:outline-primary/40", on ? "bg-mint" : "bg-line")}>
          <span className={cn("absolute top-1 h-6 w-6 rounded-full bg-white shadow-soft transition-all", on ? "left-7" : "left-1")} />
        </button>
      </div>
    </section>
  );
}
