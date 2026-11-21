import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { StudentAttendanceView } from "@/components/attendance/StudentAttendanceView";
import { getStudentAttendance, isMonth } from "@/lib/attendance-views";
import { getNow } from "@/lib/now";
import { localDateKey } from "@/lib/schedule";
import { requireUser } from "@/lib/session";

export default async function MyAttendance({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ month?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const now = getNow();
  const month = isMonth(sp.month) ? sp.month : localDateKey(now).slice(0, 7);
  const t = await getTranslations("att.my");
  const data = await getStudentAttendance(user.id, month, now);
  return (<><PageHeader title={t("title")} /><StudentAttendanceView data={data} baseHref="/attendance" /></>);
}
