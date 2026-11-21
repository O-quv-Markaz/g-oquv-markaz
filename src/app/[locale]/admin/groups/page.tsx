import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { GroupsView } from "@/components/admin/GroupsView";
import { listGroups, teacherOptions } from "@/lib/queries";
import { requireUser } from "@/lib/session";

export default async function GroupsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "group:list", locale);
  const [groups, teachers] = await Promise.all([listGroups(user, { teacher: sp.teacher, level: sp.level, status: sp.status, q: sp.q }), user.role === "ADMIN" ? teacherOptions() : []]);
  return <GroupsView groups={groups} teachers={teachers} isAdmin={user.role === "ADMIN"} filtered={!!(sp.q || sp.teacher || sp.level || sp.status)} />;
}
