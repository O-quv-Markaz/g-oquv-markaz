import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { AnnouncementEditor } from "@/components/announcements/AnnouncementEditor";
import { announcementForEditor } from "@/lib/announcement-db";
import { assignableGroups } from "@/lib/content-access";
import { Link } from "@/i18n/navigation";
import { toTashkentLocal } from "@/lib/quiz-core";
import { requireUser } from "@/lib/session";

export default async function EditAnnouncementPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const a = await announcementForEditor(user, id); // authorizes: admin, or the teacher who wrote it
  if (!a) notFound();
  const [t, groups] = await Promise.all([getTranslations("ann.ed"), assignableGroups(user)]);
  return (
    <>
      <PageHeader title={t("editTitle")} subtitle={a.title} back={<Link href="/admin/announcements" className="text-sm font-semibold text-primary">← {t("back")}</Link>} />
      <AnnouncementEditor id={a.id} groups={groups.map((g) => ({ id: g.id, name: g.name }))} isAdmin={user.role === "ADMIN"}
        initial={{ title: a.title, body: a.body, audience: a.audience, groupIds: a.groups.map((g) => g.groupId), pinned: a.pinned, sendTelegram: a.sendTelegram, publishAt: toTashkentLocal(a.publishAt), expiresAt: toTashkentLocal(a.expiresAt), status: a.status }} />
    </>
  );
}
