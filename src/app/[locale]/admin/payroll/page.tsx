import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { PayrollView } from "@/components/accounting/PayrollViews";
import { getNow } from "@/lib/now";
import { isMonth, previousMonth } from "@/lib/payroll-core";
import { payrollOverview } from "@/lib/payroll-db";
import { localDateKey } from "@/lib/schedule";
import { requireUser } from "@/lib/session";

export default async function PayrollPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "payroll:manage", locale);
  const now = getNow(), sp = await searchParams;
  const maxMonth = localDateKey(now).slice(0, 7);
  const month = sp.month && isMonth(sp.month) && sp.month <= maxMonth ? sp.month : previousMonth(now); // default: the previous month
  const data = await payrollOverview(user, month);
  if (!data) return null;
  return <PayrollView month={month} maxMonth={maxMonth} rows={data.rows} totals={data.totals} />;
}
