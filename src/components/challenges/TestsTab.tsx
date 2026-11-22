"use client";

import { Clock, FileCheck2, Loader2, Play, RotateCcw } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { startAttemptAction } from "@/app/actions/quiz";
import { EmptyState } from "@/components/admin/common";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export interface TestRow { id: string; title: string; description: string; questions: number; timeLimitMinutes: number | null; passMarkPercent: number; opensAt: string | null; closesAt: string | null; bucket: string; attemptsLeft: number | null; inProgressId: string | null; best: number | null; lastAttemptId: string | null }
const BUCKETS = ["available", "upcoming", "completed", "closed"] as const;

export function TestsTab({ rows }: { rows: TestRow[] }) {
  const t = useTranslations("chl.tests");
  const locale = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const fmt = (iso: string | null) => (iso ? new Intl.DateTimeFormat(locale === "uz" ? "uz-Latn-UZ" : locale === "ru" ? "ru-RU" : "en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tashkent" }).format(new Date(iso)) : null);
  async function start(r: TestRow) {
    setBusy(r.id);
    const x = await startAttemptAction(r.id);
    setBusy(null);
    if (!x.ok) return void toast.error(t(`err_${x.code}` as never));
    router.push(`/challenges/attempt/${x.attemptId}` as never);
  }
  if (rows.length === 0) return <EmptyState title={t("empty")} text={t("emptyText")} mood="happy" />;
  return (
    <div className="space-y-6" data-testid="tests-tab">
      {BUCKETS.map((b) => {
        const list = rows.filter((r) => r.bucket === b);
        if (!list.length) return null;
        return (
          <section key={b} data-testid={`bucket-${b}`}><h2 className="mb-3 text-xl font-semibold">{t(`bucket_${b}`)} <span className="text-base font-normal text-muted">({list.length})</span></h2>
            <ul className="grid gap-4 md:grid-cols-2">{list.map((r) => (
              <li key={r.id} className="card flex flex-col gap-3 p-5" data-testid="test-card">
                <div className="flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary"><FileCheck2 className="h-5 w-5" /></span>
                  <div className="min-w-0"><h3 className="font-display text-lg font-bold leading-snug" data-testid="test-title">{r.title}</h3>{r.description && <p className="line-clamp-2 text-sm text-muted">{r.description}</p>}</div></div>
                <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted"><span>{t("questionsN", { n: r.questions })}</span>{r.timeLimitMinutes && <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{t("minutes", { n: r.timeLimitMinutes })}</span>}<span>{t("passMark", { n: r.passMarkPercent })}</span>
                  {r.attemptsLeft !== null && <span>{t("attemptsLeft", { n: r.attemptsLeft })}</span>}</p>
                {r.opensAt && b === "upcoming" && <p className="text-sm">{t("opens", { when: fmt(r.opensAt) ?? "" })}</p>}
                {r.closesAt && (b === "available") && <p className="text-sm">{t("closes", { when: fmt(r.closesAt) ?? "" })}</p>}
                <div className="mt-auto flex flex-wrap items-center gap-3">
                  {r.best !== null && <span className={cn("rounded-full px-3 py-1 text-sm font-bold", r.best >= r.passMarkPercent ? "bg-mint/20 text-[#058a68] dark:text-mint" : "bg-pink/15 text-pink")} data-testid="test-best">{t("best", { n: r.best })}</span>}
                  {b === "available" && <button type="button" onClick={() => void start(r)} disabled={busy === r.id} data-testid="test-start" className="ml-auto flex items-center gap-2 rounded-2xl bg-primary px-5 py-2.5 font-display font-semibold text-white shadow-clay">{busy === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : r.inProgressId ? <RotateCcw className="h-4 w-4" /> : <Play className="h-4 w-4" />}{r.inProgressId ? t("resume") : r.best !== null ? t("retry") : t("start")}</button>}
                  {r.lastAttemptId && b !== "available" && <Link href={`/challenges/attempt/${r.lastAttemptId}` as never} data-testid="test-open-result" className="ml-auto rounded-2xl bg-surface-2 px-5 py-2.5 font-display font-semibold">{t("viewResult")}</Link>}
                </div>
              </li>))}</ul></section>
        );
      })}
    </div>
  );
}
