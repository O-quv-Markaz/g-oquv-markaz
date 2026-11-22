import { setRequestLocale } from "next-intl/server";
import { LibraryView } from "@/components/learning/LibraryView";
import { libraryList } from "@/lib/learn-views";
import { requireUser } from "@/lib/session";

export default async function LibraryPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const user = await requireUser(["STUDENT"]);
  const d = await libraryList(user, { q: sp.q, category: sp.category, skill: sp.skill, level: sp.level, language: sp.language, type: sp.type, sort: sp.sort, page: Number(sp.page) || 1 });
  const filtered = ["q", "category", "skill", "level", "language", "type"].some((k) => !!sp[k]);
  return <LibraryView rows={d.rows} total={d.total} page={d.page} pages={d.pages} filtered={filtered} />;
}
