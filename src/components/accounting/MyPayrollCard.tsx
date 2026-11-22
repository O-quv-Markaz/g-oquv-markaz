import { Banknote } from "lucide-react";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { monthLong } from "@/lib/weekday";
import { Link } from "@/i18n/navigation";
import { myStatements } from "@/lib/payroll-db";
import type { CurrentUser } from "@/lib/session";

/** Teacher dashboard card: the latest approved / paid statement (never a draft). */
export async function MyPayrollCard({ user }: { user: Pick<CurrentUser, "id" | "role"> }) {
  const [t, f, list, locale] = await Promise.all([getTranslations("acc.pay"), getFormatter(), myStatements(user), getLocale()]);
  const last = list[0];
  return (
    <Link href="/admin/my-payroll" className="card flex items-center gap-4 p-5 transition-colors hover:bg-primary/5" data-testid="my-payroll-card">
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-mint/25 text-[#0f7a4f]"><Banknote className="h-6 w-6" aria-hidden /></span>
      <span className="min-w-0 flex-1"><span className="block font-display text-lg font-semibold">{t("mineTitle")}</span>
        <span className="text-sm text-muted">{last ? t("cardLast", { month: monthLong(locale, last.month), status: t(`st.${last.status}` as never) }) : t("cardNone")}</span></span>
      {last && <span className="font-display text-xl font-bold" data-testid="my-payroll-card-total">{f.number(last.total)} {t("currency")}</span>}
    </Link>
  );
}
