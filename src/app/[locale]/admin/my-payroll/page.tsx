import { redirect } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { MyPayrollView } from "@/components/accounting/PayrollViews";
import { myStatements } from "@/lib/payroll-db";
import { requireUser } from "@/lib/session";

/** A teacher's own APPROVED / PAID statements (never drafts). Admin has the full payroll page instead. */
export default async function MyPayrollPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  if (user.role !== "TEACHER") redirect(`/${locale}/admin/payroll`);
  return <MyPayrollView statements={await myStatements(user)} />;
}
