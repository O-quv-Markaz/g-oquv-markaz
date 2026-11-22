import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { CategoriesView } from "@/components/accounting/CategoriesView";
import { db } from "@/lib/db";
import { listCategories } from "@/lib/expense-db";
import { requireUser } from "@/lib/session";

export default async function CategoriesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "expense:manage", locale);
  const [cats, used] = await Promise.all([listCategories(), db.expense.groupBy({ by: ["categoryId"], _count: true })]);
  return <CategoriesView categories={cats.map((c) => ({ id: c.id, key: c.key, name: c.name, isDefault: c.isDefault, isActive: c.isActive, used: used.find((u) => u.categoryId === c.id)?._count ?? 0 }))} />;
}
