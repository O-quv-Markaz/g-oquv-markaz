import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { UsersView, type Matrix } from "@/components/admin/UsersView";
import { requireUser } from "@/lib/session";
import { MATRIX_ROWS, levelFor, listStaff } from "@/lib/users-admin";

export default async function UsersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "users:manage", locale);
  const staff = await listStaff(user);
  if (!staff) return null;
  const matrix: Matrix = MATRIX_ROWS.map((r) => ({ key: r.key, admin: levelFor("ADMIN", r.actions), teacher: levelFor("TEACHER", r.actions), student: levelFor("STUDENT", r.actions) }));
  return <UsersView staff={staff} matrix={matrix} meId={user.id} />;
}
