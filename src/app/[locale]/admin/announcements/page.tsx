import { setRequestLocale } from "next-intl/server";
import { StaffAnnouncements } from "@/components/announcements/StaffAnnouncements";
import { staffAnnouncements, teacherInbox } from "@/lib/announcement-db";
import { getNow } from "@/lib/now";
import { requireUser } from "@/lib/session";

export default async function AnnouncementsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const now = getNow();
  const [rows, inbox] = await Promise.all([staffAnnouncements(user, now), teacherInbox(user, now)]);
  return <StaffAnnouncements rows={rows} inbox={inbox} />;
}
