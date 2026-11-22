import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { ExpensesView } from "@/components/accounting/ExpensesView";
import { listCategories, listExpenses } from "@/lib/expense-db";
import { getNow } from "@/lib/now";
import { localDateKey } from "@/lib/schedule";
import { requireUser } from "@/lib/session";

export default async function ExpensesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "expense:manage", locale); // admin only: a teacher sees the friendly 403 page
  const sp = await searchParams;
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const f = { from: sp.from, to: sp.to, category: sp.category, method: sp.method, status: sp.status, q: sp.q };
  const [list, categories] = await Promise.all([listExpenses(user, { ...f, page }), listCategories()]);
  if (!list) return null;
  return <ExpensesView rows={list.rows} total={list.total} page={list.page} pages={list.pages} totals={list.totals} byCategory={list.byCategory} categories={categories.map((c) => ({ id: c.id, key: c.key, name: c.name, isActive: c.isActive }))} today={localDateKey(getNow())} filters={{ from: sp.from ?? "", to: sp.to ?? "" }} filtered={Object.values(f).some(Boolean)} />;
}
