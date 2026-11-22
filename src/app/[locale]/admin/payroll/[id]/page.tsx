import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { StatementDetail } from "@/components/accounting/PayrollViews";
import { statementForAdmin } from "@/lib/payroll-db";
import { requireUser } from "@/lib/session";

export default async function StatementPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "payroll:manage", locale);
  const s = await statementForAdmin(user, id);
  if (!s) notFound();
  return <StatementDetail s={s} />;
}
