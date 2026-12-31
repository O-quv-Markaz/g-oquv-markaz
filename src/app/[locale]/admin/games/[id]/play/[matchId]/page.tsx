import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { GameScreen } from "@/components/games/GameScreen";
import type { PlayData } from "@/components/games/play/kit";
import { getMatchForPlay } from "@/lib/game-db";
import { requireUser } from "@/lib/session";

/** The projector screen of one game. Staff only: the page carries the answers. */
export default async function PlayPage({ params }: { params: Promise<{ locale: string; id: string; matchId: string }> }) {
  const { locale, id, matchId } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "game:manage", locale);
  const data = await getMatchForPlay(user, matchId);
  if (!data || data.competition.id !== id) notFound();
  return <GameScreen data={data as unknown as PlayData} />;
}
