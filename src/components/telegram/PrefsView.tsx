"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { savePrefsAction } from "@/app/actions/telegram";
import { PageHeader } from "@/components/admin/common";
import { Button } from "@/components/ui/Button";
import { Link } from "@/i18n/navigation";
import { LinkPanel } from "./LinkPanel";

type Row = { type: string; inApp: boolean; telegram: boolean };
/** "My notifications": which channel each kind of message uses. Telegram toggles work once Telegram is connected. */
export function PrefsView({ rows, linked, verified, back }: { rows: Row[]; linked: boolean; verified: boolean; back: string }) {
  const t = useTranslations("tg.prefs"); const [v, setV] = useState(rows), [pending, start] = useTransition();
  const set = (type: string, k: "inApp" | "telegram", val: boolean) => setV((s) => s.map((r) => (r.type === type ? { ...r, [k]: val } : r)));
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} back={<Link href={back as never} className="text-sm font-semibold text-primary">← {t("back")}</Link>} />
      <section className="card mb-5 p-5"><h2 className="mb-2 font-display text-lg font-semibold">{t("telegram")}</h2><LinkPanel mode="self" verified={verified} linked={linked} /></section>
      <div className="card overflow-x-auto"><table className="w-full min-w-[420px] text-left text-sm" data-testid="prefs-table">
        <thead className="bg-surface-2 font-display text-muted"><tr><th className="p-3">{t("type")}</th><th className="p-3">{t("inApp")}</th><th className="p-3">{t("tg")}</th></tr></thead>
        <tbody>{v.map((r) => (
          <tr key={r.type} className="border-t border-line/60" data-testid="pref-row" data-type={r.type}>
            <td className="p-3 font-semibold">{t(`types.${r.type}` as never)}</td>
            <td className="p-3"><input type="checkbox" checked={r.inApp} onChange={(e) => set(r.type, "inApp", e.target.checked)} aria-label={`${t(`types.${r.type}` as never)}: ${t("inApp")}`} className="h-5 w-5 accent-[rgb(var(--primary))]" data-testid="pref-inapp" /></td>
            <td className="p-3"><input type="checkbox" checked={r.telegram} disabled={!linked} onChange={(e) => set(r.type, "telegram", e.target.checked)} aria-label={`${t(`types.${r.type}` as never)}: ${t("tg")}`} className="h-5 w-5 accent-[rgb(var(--primary))]" data-testid="pref-telegram" /></td></tr>))}</tbody></table></div>
      {!linked && <p className="mt-2 text-sm text-muted">{t("needsTelegram")}</p>}
      <div className="mt-4 flex justify-end"><Button type="button" disabled={pending} onClick={() => start(async () => { const r = await savePrefsAction(v); r.ok ? toast.success(t("saved")) : toast.error(t("failed")); })} data-testid="prefs-save">{pending && <Loader2 className="h-4 w-4 animate-spin" />}{t("save")}</Button></div>
    </>
  );
}
