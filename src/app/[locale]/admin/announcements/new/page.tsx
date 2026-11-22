import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { AnnouncementEditor } from "@/components/announcements/AnnouncementEditor";
import { assignableGroups } from "@/lib/content-access";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/session";

export default async function NewAnnouncementPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const [t, groups] = await Promise.all([getTranslations("ann.ed"), assignableGroups(user)]); // teachers: their own groups only
  return (
    <>
      <PageHeader title={t("newTitle")} back={<Link href="/admin/announcements" className="text-sm font-semibold text-primary">← {t("back")}</Link>} />
      <AnnouncementEditor id={null} initial={{ title: "", body: "", audience: user.role === "ADMIN" ? "ALL_STUDENTS" : "GROUPS", groupIds: [], pinned: false, sendTelegram: false, publishAt: "", expiresAt: "", status: "DRAFT" }} groups={groups.map((g) => ({ id: g.id, name: g.name }))} isAdmin={user.role === "ADMIN"} />
    </>
  );
}
