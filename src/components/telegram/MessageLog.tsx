"use client";

import { RotateCcw } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { resendFailedAction } from "@/app/actions/telegram";
import { ClearFilters, EmptyState, FilterSelect, PageHeader, Pagination, SearchBox } from "@/components/admin/common";
import { Button } from "@/components/ui/Button";
import { Link, useRouter } from "@/i18n/navigation";

interface Row { id: string; channel: string; status: string; templateKey: string; text: string; attempts: number; lastError: string | null; scheduledAt: string; createdAt: string; to: string; chat: string }
const TONE: Record<string, string> = { SENT: "bg-mint/25 text-[#0f7a4f]", SIMULATED: "bg-sun/30 text-[#8a6100]", FAILED: "bg-pink/15 text-pink", PENDING: "bg-primary/15 text-primary" };

export function MessageLog({ rows, total, page, pages, filtered, failed }: { rows: Row[]; total: number; page: number; pages: number; filtered: boolean; failed: number }) {
  const t = useTranslations("tg.log"); const locale = useLocale(); const router = useRouter(); const [pending, start] = useTransition();
  const fmt = new Intl.DateTimeFormat(locale === "ru" ? "ru-RU" : "en-GB", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Tashkent" });
  const resend = (id: string | null) => start(async () => { const r = await resendFailedAction(id); if (r.ok) { toast.success(t("resent", { n: r.count })); router.refresh(); } });
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle", { n: total })} back={<Link href="/admin/settings" className="text-sm font-semibold text-primary">← {t("back")}</Link>}
        actions={failed > 0 ? <Button type="button" variant="ghost" onClick={() => resend(null)} disabled={pending} data-testid="resend-all"><RotateCcw className="h-4 w-4" />{t("resendAll", { n: failed })}</Button> : undefined} />
      <div className="mb-4 flex flex-wrap items-center gap-3" data-testid="log-filters">
        <SearchBox placeholder={t("search")} />
        <FilterSelect param="status" label={t("status")} options={[{ value: "", label: t("allStatuses") }, ...["PENDING", "SENT", "SIMULATED", "FAILED"].map((s) => ({ value: s, label: t(`st.${s}` as never) }))]} />
        {filtered && <ClearFilters />}
      </div>
      {rows.length === 0 ? <EmptyState title={t("empty")} text={t("emptyText")} /> : (
        <>
          <div className="card overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm" data-testid="log-table">
            <thead className="bg-surface-2 font-display text-muted"><tr><th className="p-3">{t("when")}</th><th className="p-3">{t("to")}</th><th className="p-3">{t("message")}</th><th className="p-3">{t("status")}</th><th className="p-3"><span className="sr-only">{t("actions")}</span></th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className="border-t border-line/60 align-top" data-testid="log-row" data-status={r.status}>
                <td className="whitespace-nowrap p-3">{fmt.format(new Date(r.createdAt))}</td>
                <td className="p-3">{r.to || r.chat || "–"}<span className="block text-xs text-muted">{r.channel}</span></td>
                <td className="max-w-md p-3"><span className="block text-xs font-semibold text-muted">{r.templateKey}</span><span className="whitespace-pre-wrap break-words">{r.text || "–"}</span>{r.lastError && <span className="block text-xs text-pink">{r.lastError}</span>}</td>
                <td className="p-3"><span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${TONE[r.status] ?? ""}`} data-testid="log-status">{r.status === "SIMULATED" ? t("st.SIMULATED") : t(`st.${r.status}` as never)}</span>{r.attempts > 0 && <span className="ml-1 text-xs text-muted">×{r.attempts}</span>}</td>
                <td className="p-3 text-right">{r.status === "FAILED" && <button type="button" onClick={() => resend(r.id)} disabled={pending} className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1 font-semibold text-primary hover:bg-primary/10" data-testid="resend-one"><RotateCcw className="h-4 w-4" />{t("resend")}</button>}</td></tr>))}</tbody></table></div>
          <Pagination page={page} pages={pages} total={total} />
        </>
      )}
    </>
  );
}
