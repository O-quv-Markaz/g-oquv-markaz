import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { StudentsView } from "@/components/admin/StudentsView";
import { db } from "@/lib/db";
import { listStudents } from "@/lib/queries";
import { requireUser } from "@/lib/session";

export default async function StudentsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "student:list", locale);
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const [list, groups] = await Promise.all([
    listStudents(user, { q: sp.q, status: sp.status, group: sp.group, level: sp.level, nogroup: sp.nogroup, sort: sp.sort, page }),
    db.group.findMany({
      where: { status: { not: "ARCHIVED" }, ...(user.role === "TEACHER" ? { teacherId: user.id } : {}) },
      orderBy: { name: "asc" }, select: { id: true, name: true, level: true },
    }),
  ]);
  const filtered = !!(sp.q || sp.status || sp.group || sp.level || sp.nogroup);
  return <StudentsView rows={list.rows} total={list.total} page={list.page} pages={list.pages} groups={groups} isAdmin={user.role === "ADMIN"} filtered={filtered} />;
}
