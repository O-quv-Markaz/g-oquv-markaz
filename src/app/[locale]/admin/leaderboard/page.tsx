import { setRequestLocale } from "next-intl/server";
import { BoardPage } from "@/components/leaderboard/BoardPage";
import { requireUser } from "@/lib/session";

export default async function Page({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ period?: string; scope?: string; group?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <BoardPage user={await requireUser(["ADMIN", "TEACHER"])} sp={await searchParams} basePath="/admin/leaderboard" />;
}
