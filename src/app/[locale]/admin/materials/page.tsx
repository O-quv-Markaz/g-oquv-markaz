import { setRequestLocale } from "next-intl/server";
import { MaterialsView, type StaffMaterialRow } from "@/components/learning/MaterialsView";
import { assignableGroups } from "@/lib/content-access";
import { libraryList } from "@/lib/learn-views";
import { requireUser } from "@/lib/session";

export default async function MaterialsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const [d, groups] = await Promise.all([
    libraryList(user, { q: sp.q, category: sp.category, skill: sp.skill, level: sp.level, language: sp.language, type: sp.type, status: sp.status, groupId: sp.group, page: Number(sp.page) || 1 }),
    assignableGroups(user),
  ]);
  const filtered = ["q", "category", "skill", "level", "language", "type", "status", "group"].some((k) => !!sp[k]);
  return <MaterialsView rows={d.rows as unknown as StaffMaterialRow[]} total={d.total} page={d.page} pages={d.pages} groups={groups} userId={user.id} isAdmin={user.role === "ADMIN"} filtered={filtered} />;
}
