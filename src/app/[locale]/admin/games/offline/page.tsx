import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { OfflineApp } from "@/components/games/OfflineApp";
import { requireUser } from "@/lib/session";

/** The offline games app. Only admin / teachers (checked on the server when it is loaded online; the browser keeps this copy for offline use). */
export default async function OfflineGamesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "game:manage", locale);
  return <OfflineApp locale={locale} />;
}
