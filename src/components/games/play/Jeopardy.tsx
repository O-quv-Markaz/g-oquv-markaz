"use client";

import { Gift, Trophy, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { boardFinished, cellValue, jeopardyAnswer, rankTeams, type JeopardyState } from "@/lib/game-core";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { Confetti, Flies, reducedMotion, type Fly } from "./fx";
import { ScoreBar, TeamButtons, QuestionPanel, useKeys, type GameProps } from "./kit";
import { beep } from "./sound";

type Phase = "in" | "shake" | "out";
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, reducedMotion() ? 0 : ms));
let flyId = 0;

/**
 * Jeopardy: categories x point cells. A cell flips open as a big card that grows out of the cell; the teacher picks the team that answered;
 * "+300" flies to the team, which counts up and pulses; a wrong answer shakes the card; the card shrinks back into its (now dim) cell.
 */
export function Jeopardy({ data, state, update, finish, finishing }: GameProps<JeopardyState>) {
  const t = useTranslations("games");
  const cfg = data.config as { penalty?: boolean; timer?: number };
  const [revealed, setRevealed] = useState(false);
  const [phase, setPhase] = useState<Phase>("in");
  const [from, setFrom] = useState({ x: 0, y: 0 });
  const [flies, setFlies] = useState<Fly[]>([]);
  const busy = useRef(false), latest = useRef(state), stage = useRef<HTMLDivElement>(null), card = useRef<HTMLDivElement>(null);
  latest.current = state;
  const open = state.open;
  const cell = open ? state.board[open.col]?.cells[open.row] : undefined;
  const q = cell ? data.questions[cell.questionId] : undefined;
  const done = boardFinished(state.board);
  const ranked = rankTeams(Object.entries(state.scores).map(([id, score]) => ({ id, score })));
  const winners = ranked.filter((r) => r.isWinner).map((r) => data.teams.find((x) => x.id === r.id)).filter(Boolean);

  function openCell(ci: number, ri: number, el: HTMLElement) {
    if (busy.current) return;
    const s = stage.current?.getBoundingClientRect(), c = el.getBoundingClientRect();
    if (s) setFrom({ x: c.left + c.width / 2 - (s.left + s.width / 2), y: c.top + c.height / 2 - (s.top + s.height / 2) });
    setRevealed(false); setPhase("in"); beep("tick");
    update({ ...state, open: { col: ci, row: ri } });
  }
  async function answer(teamIndex: number | null, correct: boolean) {
    if (!open || !cell || busy.current) return;
    const team = teamIndex === null ? null : data.teams[teamIndex]?.id ?? null;
    if (teamIndex !== null && !team) return;
    busy.current = true;
    const good = correct && !!team;
    beep(good ? "ok" : "wrong");
    const next = jeopardyAnswer(state, open.col, open.row, team, correct, !!cfg.penalty);
    if (good) {
      const from0 = card.current?.getBoundingClientRect(), to = document.querySelector(`[data-score-id="${team}"]`)?.getBoundingClientRect();
      if (from0 && to && !reducedMotion()) {
        const id = ++flyId, tm = data.teams.find((x) => x.id === team)!;
        setFlies((f) => [...f, { id, text: `+${cellValue(cell)}`, x: from0.left + from0.width / 2, y: from0.top + from0.height / 2, dx: to.left + to.width / 2 - (from0.left + from0.width / 2), dy: to.top + to.height / 2 - (from0.top + from0.height / 2), color: tm.color === "#fdcb6e" ? "#ffffff" : "#ffe08f" }]);
        setTimeout(() => setFlies((f) => f.filter((x) => x.id !== id)), 1100);
      }
    } else setPhase("shake");
    update({ ...next, open }); // the points and the closed cell are saved now; the card is still on screen
    await wait(good ? 700 : 600);
    setPhase("out");
    await wait(450);
    update({ board: latest.current.board, scores: latest.current.scores });
    setRevealed(false); setPhase("in");
    busy.current = false;
  }
  useKeys((k) => {
    if (!open) return;
    if (k === " ") setRevealed(true);
    else if (k === "0") void answer(null, false);
    else void answer(Number(k) - 1, true);
  });

  return (
    <div className="flex h-full flex-col gap-4">
      <div ref={stage} className="relative min-h-0 flex-1">
        <div className={cn("h-full overflow-auto transition-opacity duration-300 motion-reduce:transition-none", open && "opacity-25")} inert={!!open} aria-hidden={!!open}>
          <div className="grid h-full min-w-[640px] gap-2" style={{ gridTemplateColumns: `repeat(${state.board.length}, minmax(0, 1fr))`, gridTemplateRows: `auto repeat(${state.board[0]?.cells.length ?? 5}, minmax(0, 1fr))` }} data-testid="game-board">
            {state.board.map((col, ci) => (
              <div key={`h${ci}`} className="grid place-items-center rounded-2xl bg-white/20 px-2 py-3 text-center font-display text-xl font-extrabold uppercase lg:text-2xl">{data.categories[col.categoryId] ?? ""}</div>
            ))}
            {state.board[0]?.cells.map((_, ri) => state.board.map((col, ci) => {
              const c = col.cells[ri]!;
              const current = open?.col === ci && open.row === ri;
              return (
                <button key={`${ci}-${ri}`} type="button" disabled={c.used} onClick={(e) => openCell(ci, ri, e.currentTarget)} data-testid={`game-cell-${ci}-${ri}`}
                  className={cn("grid place-items-center rounded-2xl font-display text-3xl font-extrabold transition-transform duration-150 motion-reduce:transition-none lg:text-5xl", current && "opacity-0", c.used ? "g-dim bg-white/5 text-transparent" : "bg-primary text-sun shadow-lg hover:scale-[1.04] active:scale-95")}>
                  {c.used ? "·" : c.points}
                </button>
              );
            }))}
          </div>
        </div>

        {open && cell && q && (
          <div className="absolute inset-0 z-10 grid place-items-center overflow-auto p-2" data-testid="game-card-layer">
            <div ref={card} className={cn("relative w-full max-w-5xl rounded-[2rem] bg-[#2b2290] p-6 shadow-2xl ring-2 sm:p-10", cell.bonus ? "ring-sun" : "ring-white/25", phase === "in" && "g-flip-in", phase === "shake" && "g-shake", phase === "out" && "g-flip-out")}
              style={{ "--fx": `${from.x}px`, "--fy": `${from.y}px` } as React.CSSProperties} data-testid="game-card" data-phase={phase}>
              {cell.bonus && <div className="g-glow-loop pointer-events-none absolute -inset-4 -z-10 rounded-[2.5rem] bg-gradient-to-br from-yellow-300 via-amber-400 to-yellow-500 blur-2xl" aria-hidden data-testid="game-bonus-glow" />}
              {cell.bonus && (
                <p className="g-bonus mb-3 flex items-center justify-center gap-3 font-display text-5xl font-extrabold uppercase tracking-wide text-sun drop-shadow-[0_2px_8px_rgb(0_0_0/0.5)] sm:text-7xl" data-testid="game-bonus-text"><Gift className="h-10 w-10 sm:h-14 sm:w-14" aria-hidden />{t("play.bonusTitle")}</p>
              )}
              <QuestionPanel q={q} seconds={cfg.timer ?? 0} revealed={revealed} onReveal={() => setRevealed(true)} label={cell.bonus ? `${cellValue(cell)} ×2` : String(cell.points)} delayText>
                <p className="text-lg font-semibold opacity-80">{t("play.whoAnswered")}</p>
                <TeamButtons teams={data.teams} onPick={(i) => void answer(i, true)} testid="game-correct" />
                {cfg.penalty && (
                  <div className="flex flex-wrap justify-center gap-2" data-testid="game-wrong-row">
                    {data.teams.map((tm, i) => <button key={tm.id} type="button" onClick={() => void answer(i, false)} data-testid={`game-wrong-${i}`} className="rounded-xl bg-pink/80 px-4 py-2 font-bold text-white hover:bg-pink">✗ {tm.name} −{cellValue(cell)}</button>)}
                  </div>
                )}
                <button type="button" onClick={() => void answer(null, false)} data-testid="game-nobody" className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-4 py-2 font-bold hover:bg-white/25"><X className="h-4 w-4" aria-hidden />{t("play.nobody")} <kbd className="rounded bg-white/20 px-2 text-sm">0</kbd></button>
              </QuestionPanel>
            </div>
          </div>
        )}
      </div>
      <ScoreBar teams={data.teams} scores={state.scores} />
      <Flies flies={flies} />
      {done && !open && (
        <div className="space-y-3 text-center" data-testid="game-jeopardy-done">
          {winners.length > 0 && (
            <>
              <Confetti />
              <div className="flex flex-wrap items-center justify-center gap-4">
                {winners.map((w) => (
                  <div key={w!.id} className="g-win flex items-center gap-3 rounded-3xl px-8 py-4 text-3xl font-extrabold text-white shadow-2xl" style={{ backgroundColor: w!.color }} data-testid="game-winner-card"><Trophy className="h-9 w-9 text-sun" aria-hidden />{w!.name}</div>
                ))}
              </div>
            </>
          )}
          <Button onClick={finish} loading={finishing} data-testid="game-finish-match">{t("play.finish")}</Button>
        </div>
      )}
    </div>
  );
}
