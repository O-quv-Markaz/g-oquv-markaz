import { Trophy } from "lucide-react";
import { getTranslations } from "next-intl/server";

type Team = { id: string; name: string; color: string; finalScore: number | null; finalRank: number | null; isWinner: boolean; members: { student: { id: string; fullName: string } }[] };
type Result = { id: string; title: string; date: Date; description: string; teams: Team[]; matches: { id: string; type: string; results: { teamId: string; score: number; rank: number }[] }[]; awards: { id: string; prizeName: string; teamId: string | null; student: { fullName: string } | null }[] };

/** A finished competition: places, scores per game, members and prizes. No questions or answers are ever part of this. */
export async function ResultView({ c, meId }: { c: Result; meId?: string }) {
  const t = await getTranslations("games");
  const tf = t as unknown as (key: string) => string;
  const name = (id: string) => c.teams.find((x) => x.id === id)?.name ?? "";
  return (
    <div className="space-y-6" data-testid="game-result">
      <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {c.teams.map((tm) => (
          <li key={tm.id} className="card space-y-2 border-t-8 p-4" style={{ borderTopColor: tm.color }} data-testid="game-result-team">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-lg font-bold">{tm.finalRank}. {tm.name}</span>
              {tm.isWinner && <span className="inline-flex items-center gap-1 rounded-full bg-sun px-3 py-1 text-sm font-extrabold text-deep"><Trophy className="h-4 w-4" aria-hidden />{t("result.winner")}</span>}
            </div>
            <p className="font-display text-3xl font-extrabold">{tm.finalScore}</p>
            <p className="text-sm text-muted">{tm.members.map((m) => (m.student.id === meId ? `★ ${m.student.fullName}` : m.student.fullName)).join(", ")}</p>
          </li>
        ))}
      </ol>
      {c.matches.length > 0 && (
        <section className="space-y-2"><h2 className="font-display text-xl font-bold">{t("result.games")}</h2>
          {c.matches.map((m) => (
            <div key={m.id} className="card p-4"><b>{tf(`type.${m.type}`)}</b>
              {m.results.length === 0 ? <span className="ml-2 text-sm text-muted">{t("result.noScores")}</span> : <ul className="mt-1 text-sm">{m.results.map((r) => <li key={r.teamId}>{r.rank}. {name(r.teamId)} — {r.score}</li>)}</ul>}
            </div>
          ))}
        </section>
      )}
      {c.awards.length > 0 && (
        <section className="space-y-2"><h2 className="font-display text-xl font-bold">{t("result.prizes")}</h2>
          <ul className="flex flex-wrap gap-2">{c.awards.map((a) => <li key={a.id} className="rounded-full bg-surface px-4 py-2 font-semibold shadow-soft">🎁 {a.prizeName} → {a.student?.fullName ?? name(a.teamId ?? "")}</li>)}</ul>
        </section>
      )}
    </div>
  );
}
