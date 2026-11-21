import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { TeachersView } from "@/components/admin/TeachersView";
import { listTeachers } from "@/lib/queries";
import { requireUser } from "@/lib/session";

export default async function TeachersPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ q?: string; status?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "teacher:list", locale);
  const rows = await listTeachers({ q: sp.q, status: sp.status });
  return <TeachersView rows={rows} filtered={!!(sp.q || sp.status)} />;
}
