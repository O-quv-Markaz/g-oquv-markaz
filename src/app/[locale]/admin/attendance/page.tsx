import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { PageHeader } from "@/components/admin/common";
import { LiveBoard } from "@/components/attendance/LiveBoard";
import { SectionTabs } from "@/components/attendance/SectionTabs";
import { getBoard } from "@/lib/attendance-views";
import { getNow } from "@/lib/now";
import { requireUser } from "@/lib/session";

export default async function AttendanceToday({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "schedule:read", locale);
  const t = await getTranslations("att");
  const board = await getBoard(user, getNow());
  const tabs = [{ key: "today", label: t("tabs.today"), href: "/admin/attendance" }, { key: "qr", label: t("tabs.qr"), href: "/admin/attendance/qr" }, ...(user.role === "ADMIN" ? [{ key: "settings", label: t("tabs.settings"), href: "/admin/settings" }] : [])];
  return (
    <>
      <PageHeader title={t("board.title")} subtitle={t("board.subtitle")} />
      <SectionTabs current="today" items={tabs} />
      <LiveBoard initial={board} isAdmin={user.role === "ADMIN"} />
    </>
  );
}
