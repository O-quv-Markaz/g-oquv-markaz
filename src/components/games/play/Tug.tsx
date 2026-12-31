"use client";

import { Trophy } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { tugPercent, tugPull, type TugState } from "@/lib/game-core";
import { Button } from "@/components/ui/Button";
import { QuestionPanel, TeamButtons, useKeys, type GameProps } from "./kit";
import { beep } from "./sound";

interface TugGame { tug: TugState; queue: string[]; index: number }

/** Tug of war: the team that answered first correctly pulls the marker one step; the marker slides; the line wins. */
export function Tug({ data, state, update, finish, finishing }: GameProps<TugGame>) {
  const t = useTranslations("games");
  const cfg = data.config as { teamIds: string[]; timer?: number };
  const teamA = data.teams.find((x) => x.id === cfg.teamIds[0])!, teamB = data.teams.find((x) => x.id === cfg.teamIds[1])!;
  const [revealed, setRevealed] = useState(false);
  const { tug } = state;
  const q = data.questions[state.queue[state.index] ?? ""];
  const pull = (who: "A" | "B" | null) => {
    const next = tugPull(tug, who);
    beep(next.finished ? "win" : who ? "ok" : "wrong");
    setRevealed(false);
    update({ tug: next, queue: state.queue, index: state.index + 1 });
  };
  useKeys((k) => {
    if (tug.finished) return;
    if (k === " ") setRevealed(true); else if (k === "1") pull("A"); else if (k === "2") pull("B"); else if (k === "0") pull(null);
  });
  const pct = tugPercent(tug);
  const winner = tug.winner === "A" ? teamA : tug.winner === "B" ? teamB : null;
  return (
    <div className="flex h-full flex-col justify-between gap-6">
      <div className="space-y-3" data-testid="game-rope-area">
        <div className="flex justify-between text-2xl font-extrabold">
          <span style={{ color: teamA.color }} className="drop-shadow">{teamA.name}</span><span style={{ color: teamB.color }} className="drop-shadow">{teamB.name}</span>
        </div>
        <div className="relative h-14" role="img" aria-label={t("play.rope")}>
          <div className="absolute inset-x-0 top-1/2 h-4 -translate-y-1/2 rounded-full bg-gradient-to-r from-amber-700 via-amber-500 to-amber-700" />
          <div className="absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 bg-white/50" />
          <div className="absolute inset-y-0 left-0 w-2 rounded bg-white/70" /><div className="absolute inset-y-0 right-0 w-2 rounded bg-white/70" />
          <div className="absolute top-1/2 grid h-14 w-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-pink text-2xl shadow-lg transition-[left] duration-700 ease-out motion-reduce:transition-none" style={{ left: `${pct}%` }} data-testid="game-marker" data-pct={pct}>🚩</div>
        </div>
        <p className="text-center text-lg font-semibold opacity-80" data-testid="game-tug-info">{t("play.tugInfo", { asked: Math.min(tug.asked + 1, tug.questions), total: tug.questions, steps: tug.steps })}</p>
      </div>
      <div className="flex flex-1 items-center">
        {tug.finished ? (
          <div className="mx-auto flex flex-col items-center gap-5 text-center" data-testid="game-tug-done">
            <Trophy className="h-24 w-24 text-sun motion-safe:animate-bounce" aria-hidden />
            <p className="font-display text-6xl font-extrabold">{winner ? winner.name : t("play.tie")}</p>
            <Button onClick={finish} loading={finishing} data-testid="game-finish-match">{t("play.finish")}</Button>
          </div>
        ) : q ? (
          <QuestionPanel q={q} seconds={cfg.timer ?? 0} revealed={revealed} onReveal={() => setRevealed(true)} label={`${t("play.question")} ${tug.asked + 1}`}>
            <TeamButtons teams={[teamA, teamB]} onPick={(i) => pull(i === 0 ? "A" : "B")} label={(tm) => `${tm.name} ✓`} />
            <button type="button" onClick={() => pull(null)} data-testid="game-nobody" className="rounded-xl bg-white/15 px-4 py-2 font-bold hover:bg-white/25">{t("play.nobody")} <kbd className="rounded bg-white/20 px-2 text-sm">0</kbd></button>
          </QuestionPanel>
        ) : <p className="mx-auto text-2xl">{t("play.noQuestions")}</p>}
      </div>
    </div>
  );
}
