import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { PaymentsView } from "@/components/billing/PaymentsView";
import { getTeachersCanRecord } from "@/lib/billing-db";
import { getPaymentsList, paymentFilterOptions, scopeOf } from "@/lib/billing-views";
import { isYmd } from "@/lib/billing-core";
import { getNow } from "@/lib/now";
import { localDateKey } from "@/lib/schedule";
import { requireUser } from "@/lib/session";

export default async function PaymentsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "billing:list", locale);
  const scope = scopeOf(user);
  const now = getNow();
  const [data, opts, teachersCan] = await Promise.all([
    getPaymentsList(scope, {
      from: sp.from && isYmd(sp.from) ? sp.from : undefined, to: sp.to && isYmd(sp.to) ? sp.to : undefined, method: sp.method, groupId: sp.group,
      receiverId: sp.by, status: sp.status, q: sp.q, page: Number(sp.page) || 1,
    }),
    paymentFilterOptions(scope), getTeachersCanRecord(),
  ]);
  const isAdmin = user.role === "ADMIN";
  const filtered = ["from", "to", "method", "group", "by", "status", "q"].some((k) => !!sp[k]);
  return <PaymentsView {...data} {...opts} canRecord={isAdmin || teachersCan} canVoid={isAdmin} today={localDateKey(now)} filtered={filtered} />;
}
