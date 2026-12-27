import { setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { MyPayments } from "@/components/billing/MyPaymentBits";
import { ReceiptPanel } from "@/components/receipts/ReceiptPanel";
import { getStudentBilling } from "@/lib/billing-views";
import { getNow } from "@/lib/now";
import { can } from "@/lib/permissions";
import { requireUser } from "@/lib/session";

export default async function MyPaymentsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  if (!can(user, "payment:read", { id: user.id })) redirect({ href: "/dashboard", locale });
  return (
    <div className="space-y-6">
      <MyPayments billing={await getStudentBilling(user.id, getNow())} locale={locale} />
      <ReceiptPanel viewer={user} students={[{ id: user.id, name: user.fullName }]} locale={locale} />
    </div>
  );
}
