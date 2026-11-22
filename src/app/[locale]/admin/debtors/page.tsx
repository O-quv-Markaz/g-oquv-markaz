import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { DebtorsView } from "@/components/billing/DebtorsView";
import { getTeachersCanRecord } from "@/lib/billing-db";
import { getDebtors, paymentFilterOptions, scopeOf, type DebtorBucket } from "@/lib/billing-views";
import { getNow } from "@/lib/now";
import { localDateKey } from "@/lib/schedule";
import { requireUser } from "@/lib/session";

const BUCKETS: DebtorBucket[] = ["overdue", "dueSoon", "paidMonth", "all"];

export default async function DebtorsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ bucket?: string; group?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "billing:list", locale);
  const scope = scopeOf(user);
  const now = getNow();
  const bucket = BUCKETS.find((b) => b === sp.bucket) ?? "overdue";
  const [data, opts, teachersCan] = await Promise.all([getDebtors(scope, now, { bucket, groupId: sp.group }), paymentFilterOptions(scope), getTeachersCanRecord()]);
  return <DebtorsView data={data} groups={opts.groups} canRecord={user.role === "ADMIN" || teachersCan} today={localDateKey(now)} />;
}
