"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveDuelSettingsAction } from "@/app/actions/duel";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";

/** Settings -> Learning: admin switches duels off, or restricts them to the same group. */
export function DuelSettingsForm({ initial }: { initial: { duelsEnabled: boolean; duelsAcrossGroups: boolean } }) {
  const t = useTranslations("duel.settings");
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [pending, start] = useTransition();
  return (
    <form method="post" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await saveDuelSettingsAction(v); if (r.ok) { toast.success(t("saved")); router.refresh(); } else toast.error(t("error")); }); }} className="card space-y-4 p-5 sm:p-6" data-testid="duel-settings-form">
      <div><h2 className="text-2xl font-bold">{t("title")}</h2><p className="mt-1 text-muted">{t("subtitle")}</p></div>
      {([["duelsEnabled", t("enabled")], ["duelsAcrossGroups", t("across")]] as const).map(([k, label]) => (
        <label key={k} className="flex cursor-pointer items-center gap-3 rounded-2xl bg-surface-2 px-4 py-3 ring-1 ring-line"><input type="checkbox" checked={v[k]} disabled={k === "duelsAcrossGroups" && !v.duelsEnabled} onChange={(e) => setV((s) => ({ ...s, [k]: e.target.checked }))} data-testid={`ds-${k}`} className="h-5 w-5 accent-[rgb(var(--primary))]" /><span className="font-semibold">{label}</span></label>
      ))}
      <Button type="submit" disabled={pending} data-testid="ds-save">{t("save")}</Button>
    </form>
  );
}
