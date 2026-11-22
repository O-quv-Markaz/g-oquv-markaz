import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { requireCan } from "@/components/admin/guard";
import { EditMaterial } from "@/components/learning/EditMaterial";
import { assignableGroups } from "@/lib/content-access";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";

export default async function EditMaterialPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const m = await db.material.findUnique({ where: { id }, include: { groups: { select: { groupId: true } } } });
  if (!m) notFound();
  requireCan(user, "content:edit", locale, { createdById: m.createdById });
  return (
    <EditMaterial isAdmin={user.role === "ADMIN"} groups={await assignableGroups(user)}
      initial={{ id: m.id, title: m.title, description: m.description, type: m.type, category: m.category, skill: m.skill, level: m.level, language: m.language, originalName: m.originalName, sizeBytes: m.sizeBytes, url: m.url, coverPath: m.coverPath, allowDownload: m.allowDownload, status: m.status, visibility: m.visibility, groupIds: m.groups.map((g) => g.groupId), hasFile: !!m.storagePath }} />
  );
}
