"use client";

import { Trophy } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { placePoints, raceAdvance, raceFinished, raceStandings, type RaceState } from "@/lib/game-core";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { Confetti } from "./fx";
import { QuestionPanel, TeamButtons, useKeys, type GameProps } from "./kit";
import { beep } from "./sound";

interface RaceGame { race: RaceState; queue: string[]; index: number }
const HEROES = ["🚗", "🏎️", "🚀", "🚲", "🛵", "🐎"];

/** Race: every team has a lane; a correct answer moves its hero forward (a harder question = more distance); first over the line wins. */
export function Race({ data, state, update, finish, finishing }: GameProps<RaceGame>) {
  const t = useTranslations("games");
  const cfg = data.config as { teamIds: string[]; timer?: number };
  const teams = cfg.teamIds.map((id) => data.teams.find((x) => x.id === id)!).filter(Boolean);
  const [revealed, setRevealed] = useState(false);
  const { race } = state;
  const q = data.questions[state.queue[state.index] ?? ""];
  const over = raceFinished(race) || state.index >= state.queue.length;
  const advance = (i: number | null) => {
    if (!q) return;
    const next = i === null ? race : raceAdvance(race, teams[i]?.id ?? "", q.difficulty);
    beep(next.order.length > race.order.length ? "win" : i === null ? "wrong" : "ok");
    setRevealed(false);
    update({ race: next, queue: state.queue, index: state.index + 1 });
  };
  useKeys((k) => { if (over) return; if (k === " ") setRevealed(true); else if (k === "0") advance(null); else advance(Number(k) - 1); });
  const standings = raceStandings(race);
  return (
    <div className="flex h-full flex-col gap-5">
      <div className="space-y-2" data-testid="game-lanes">
        {teams.map((tm, i) => {
          const d = race.distance[tm.id] ?? 0;
          return (
            <div key={tm.id} className="relative h-16 overflow-hidden rounded-2xl bg-white/10" data-testid={`game-lane-${i}`} data-distance={d}>
              <div className="absolute inset-y-0 right-0 w-3 bg-[repeating-linear-gradient(0deg,#fff_0_8px,#222_8px_16px)]" />
              <div className="absolute inset-y-0 left-0 flex items-center px-3 text-sm font-extrabold text-white" style={{ backgroundColor: tm.color, width: "9rem" }}><span className="truncate">{tm.name}</span></div>
              <div className="absolute inset-y-0 left-36 right-6">
                {/* the hero moves with transform only (a layer as wide as the lane, shifted by a percentage of its width) and hops at every step */}
                <div className="absolute inset-0 transition-transform duration-700 ease-out motion-reduce:transition-none" style={{ transform: `translate3d(${(d / race.finish) * 92}%, 0, 0)` }}>
                  <span key={d} className={cn("absolute left-0 top-1/2 -mt-5 block text-4xl", d > 0 && "g-hop")}>{HEROES[i % HEROES.length]}</span>
                </div>
              </div>
              {race.order[0] === tm.id && <div className="g-flash pointer-events-none absolute inset-0 rounded-2xl bg-sun" aria-hidden data-testid="game-lane-win" />}
            </div>
          );
        })}
      </div>
      <div className="flex flex-1 items-center">
        {over ? (
          <div className="mx-auto flex flex-col items-center gap-4 text-center" data-testid="game-race-done">
            <Confetti />
            <Trophy className="h-20 w-20 text-sun" aria-hidden />
            <ol className="space-y-2 text-3xl font-extrabold">
              {standings.map((s) => {
                const tm = data.teams.find((x) => x.id === s.id);
                return <li key={s.id} className={cn("rounded-2xl px-6 py-2", s.rank === 1 && "g-win text-5xl text-white shadow-2xl")} style={s.rank === 1 ? { backgroundColor: tm?.color } : undefined} data-testid={s.rank === 1 ? "game-winner-card" : undefined}>{s.rank}. {tm?.name} <span className={s.rank === 1 ? "text-white/90" : "text-sun"}>+{placePoints(s.rank)}</span></li>;
              })}
            </ol>
            <Button onClick={finish} loading={finishing} data-testid="game-finish-match">{t("play.finish")}</Button>
          </div>
        ) : q ? (
          <QuestionPanel key={state.index} q={q} seconds={cfg.timer ?? 0} revealed={revealed} onReveal={() => setRevealed(true)} label={`+${q.difficulty}`}>
            <TeamButtons teams={teams} onPick={advance} label={(tm) => `${tm.name} ✓`} />
            <button type="button" onClick={() => advance(null)} data-testid="game-nobody" className="rounded-xl bg-white/15 px-4 py-2 font-bold hover:bg-white/25">{t("play.nobody")} <kbd className="rounded bg-white/20 px-2 text-sm">0</kbd></button>
          </QuestionPanel>
        ) : null}
      </div>
    </div>
  );
}
