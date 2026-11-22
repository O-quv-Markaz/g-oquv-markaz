import { getTranslations, setRequestLocale } from "next-intl/server";
import { EmptyState, PageHeader } from "@/components/admin/common";
import { AnnouncementCards } from "@/components/announcements/AnnouncementCards";
import { studentAnnouncements } from "@/lib/announcement-db";
import { getNow } from "@/lib/now";
import { requireUser } from "@/lib/session";

export default async function AnnouncementsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const [t, items] = await Promise.all([getTranslations("ann.student"), studentAnnouncements(user, getNow())]);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      {items.length === 0 ? <EmptyState title={t("empty")} text={t("emptyText")} mood="happy" /> : <AnnouncementCards items={items} />}
    </div>
  );
}
