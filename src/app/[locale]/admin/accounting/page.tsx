import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { PnlView } from "@/components/accounting/PnlView";
import { loadProfitAndLoss } from "@/lib/accounting-db";
import { getNow } from "@/lib/now";
import { isMonth } from "@/lib/payroll-core";
import { localDateKey } from "@/lib/schedule";
import { requireUser } from "@/lib/session";

export default async function AccountingPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "pnl:view", locale); // admin only
  const sp = await searchParams, maxMonth = localDateKey(getNow()).slice(0, 7);
  const month = sp.month && isMonth(sp.month) && sp.month <= maxMonth ? sp.month : maxMonth;
  const data = await loadProfitAndLoss(user, month);
  if (!data) return null;
  return <PnlView data={data} month={month} maxMonth={maxMonth} />;
}
