import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { requireCan } from "@/components/admin/guard";
import { ReceiptQueue } from "@/components/receipts/ReceiptQueue";
import { Link } from "@/i18n/navigation";
import { getNow } from "@/lib/now";
import { getPaySettings } from "@/lib/pay-settings";
import { receiptQueue } from "@/lib/receipt-db";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

/** Payment receipts waiting for a decision (oldest first) and the decided ones. Admin only. */
export default async function ReceiptsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const user = await requireUser(["ADMIN"]);
  requireCan(user, "receipt:review", locale);
  const t = await getTranslations("rcp");
  const decided = sp.tab === "decided";
  const [rows, settings] = await Promise.all([receiptQueue(user, decided ? "DECIDED" : "PENDING", getNow()), getPaySettings()]);
  const tab = (active: boolean) => cn("rounded-2xl px-4 py-2 font-display text-sm font-semibold", active ? "bg-primary text-white shadow-clay" : "bg-surface shadow-soft");
  return (
    <div className="space-y-5">
      <PageHeader title={t("queue.title")} subtitle={t("queue.subtitle")} />
      <div className="flex gap-2" role="tablist">
        <Link href="/admin/receipts" className={tab(!decided)} data-testid="rc-tab-pending">{t("queue.tabPending")}</Link>
        <Link href="/admin/receipts?tab=decided" className={tab(decided)} data-testid="rc-tab-decided">{t("queue.tabDecided")}</Link>
      </div>
      <ReceiptQueue rows={rows ?? []} methods={settings.methods} locale={locale} decided={decided} />
    </div>
  );
}
