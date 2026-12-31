"use client";

import { Gift, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { boardFinished, cellValue, jeopardyAnswer, type JeopardyState } from "@/lib/game-core";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { ScoreBar, TeamButtons, QuestionPanel, useKeys, type GameProps } from "./kit";
import { beep } from "./sound";

/** Jeopardy: categories x point cells. A cell opens its question large; the teacher picks the team that answered; the cell closes. */
export function Jeopardy({ data, state, update, finish, finishing }: GameProps<JeopardyState>) {
  const t = useTranslations("games");
  const cfg = data.config as { penalty?: boolean; timer?: number };
  const [revealed, setRevealed] = useState(false);
  const open = state.open;
  const cell = open ? state.board[open.col]?.cells[open.row] : undefined;
  const q = cell ? data.questions[cell.questionId] : undefined;
  const done = boardFinished(state.board);

  function answer(teamIndex: number | null, correct: boolean) {
    if (!open) return;
    const team = teamIndex === null ? null : data.teams[teamIndex]?.id ?? null;
    if (teamIndex !== null && !team) return;
    beep(correct && team ? "ok" : "wrong");
    update({ ...jeopardyAnswer(state, open.col, open.row, team, correct, !!cfg.penalty), open: undefined });
    setRevealed(false);
  }
  useKeys((k) => {
    if (!open) return;
    if (k === " ") setRevealed(true);
    else if (k === "0") answer(null, false);
    else answer(Number(k) - 1, true);
  });

  if (open && cell && q) {
    return (
      <QuestionPanel q={q} seconds={cfg.timer ?? 0} revealed={revealed} onReveal={() => setRevealed(true)} label={cell.bonus ? `${cellValue(cell)} ×2` : String(cell.points)}>
        {cell.bonus && <p className="flex items-center gap-2 text-2xl font-extrabold text-sun"><Gift className="h-7 w-7" aria-hidden />{t("play.bonus")}</p>}
        <p className="text-lg font-semibold opacity-80">{t("play.whoAnswered")}</p>
        <TeamButtons teams={data.teams} onPick={(i) => answer(i, true)} testid="game-correct" />
        {cfg.penalty && (
          <div className="flex flex-wrap justify-center gap-2" data-testid="game-wrong-row">
            {data.teams.map((tm, i) => <button key={tm.id} type="button" onClick={() => answer(i, false)} data-testid={`game-wrong-${i}`} className="rounded-xl bg-pink/80 px-4 py-2 font-bold text-white hover:bg-pink">✗ {tm.name} −{cellValue(cell)}</button>)}
          </div>
        )}
        <button type="button" onClick={() => answer(null, false)} data-testid="game-nobody" className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-4 py-2 font-bold hover:bg-white/25"><X className="h-4 w-4" aria-hidden />{t("play.nobody")} <kbd className="rounded bg-white/20 px-2 text-sm">0</kbd></button>
      </QuestionPanel>
    );
  }
  return (
    <div className="flex h-full flex-col gap-4">
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="grid h-full min-w-[640px] gap-2" style={{ gridTemplateColumns: `repeat(${state.board.length}, minmax(0, 1fr))`, gridTemplateRows: `auto repeat(${state.board[0]?.cells.length ?? 5}, minmax(0, 1fr))` }} data-testid="game-board">
          {state.board.map((col, ci) => (
            <div key={`h${ci}`} className="grid place-items-center rounded-2xl bg-white/20 px-2 py-3 text-center font-display text-xl font-extrabold uppercase lg:text-2xl">{data.categories[col.categoryId] ?? ""}</div>
          ))}
          {state.board[0]?.cells.map((_, ri) => state.board.map((col, ci) => {
            const c = col.cells[ri]!;
            return (
              <button key={`${ci}-${ri}`} type="button" disabled={c.used} onClick={() => { setRevealed(false); update({ ...state, open: { col: ci, row: ri } }); }} data-testid={`game-cell-${ci}-${ri}`}
                className={cn("grid place-items-center rounded-2xl font-display text-3xl font-extrabold transition-transform duration-150 motion-reduce:transition-none lg:text-5xl", c.used ? "bg-white/5 text-transparent" : "bg-primary text-sun shadow-lg hover:scale-[1.04] active:scale-95")}>
                {c.used ? "·" : c.points}
              </button>
            );
          }))}
        </div>
      </div>
      <ScoreBar teams={data.teams} scores={state.scores} />
      {done && <div className="text-center"><Button onClick={finish} loading={finishing} data-testid="game-finish-match">{t("play.finish")}</Button></div>}
    </div>
  );
}
