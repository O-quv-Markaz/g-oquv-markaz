import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { DuelArena } from "@/components/challenges/DuelArena";
import { duelResult } from "@/lib/duel-db";
import { requireUser } from "@/lib/session";

export default async function DuelPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const r = await duelResult(user, id); // null unless the student is one of the two players
  if (!r) notFound();
  const meta = { id: r.id, status: r.status, challengerIsMe: r.challengerIsMe, me: r.me, opponent: r.opponent, myRun: r.myRun };
  return <DuelArena meta={meta} initial={r.completed ? (r as never) : null} />;
}
