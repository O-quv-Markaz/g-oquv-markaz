"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { createMatchAction } from "@/app/actions/games";
import { Field, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import { GAME_TYPES, type GameType } from "@/lib/game-core";
import { cn } from "@/lib/utils";
import { selectCls, useGameToast } from "./shared";

/** Adds a game (Jeopardy / tug of war / race / wheel) to a competition and opens its projector screen. */
/** `onCreate` = the offline app (saves in the browser and opens its own screen); without it the server action is used. */
export function MatchCreator({ competitionId, teams, categories, onCreate }: { competitionId: string; teams: { id: string; name: string }[]; categories: { id: string; name: string }[]; onCreate?: (cfg: unknown) => Promise<{ ok: boolean; code?: string; id?: string }> }) {
  const t = useTranslations("games");
  const tf = t as unknown as (key: string) => string;
  const router = useRouter();
  const check = useGameToast();
  const [type, setType] = useState<GameType>("JEOPARDY");
  const [cats, setCats] = useState<string[]>(categories.slice(0, 5).map((c) => c.id));
  const [rows, setRows] = useState(5), [bonus, setBonus] = useState(true), [penalty, setPenalty] = useState(false), [timer, setTimer] = useState(30);
  const [a, setA] = useState(teams[0]?.id ?? ""), [b, setB] = useState(teams[1]?.id ?? "");
  const [raceTeams, setRaceTeams] = useState<string[]>(teams.slice(0, 6).map((x) => x.id));
  const [questions, setQuestions] = useState(15), [steps, setSteps] = useState(5), [finish, setFinish] = useState(10);
  const [source, setSource] = useState("TEAMS"), [custom, setCustom] = useState(""), [removeChosen, setRemoveChosen] = useState(false);
  const [busy, setBusy] = useState(false);
  const toggle = (list: string[], id: string, set: (v: string[]) => void) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  async function create() {
    let cfg: unknown;
    if (type === "JEOPARDY") cfg = { type, categoryIds: cats, rows, bonus, penalty, timer };
    else if (type === "TUG") cfg = { type, teamIds: [a, b], questions, steps, categoryIds: cats, timer };
    else if (type === "RACE") cfg = { type, teamIds: raceTeams, questions, finish, categoryIds: cats, timer };
    else cfg = { type, source, custom: custom.split("\n").map((s) => s.trim()).filter(Boolean), removeChosen };
    setBusy(true);
    const r = onCreate ? await onCreate(cfg) : await createMatchAction(competitionId, cfg);
    setBusy(false);
    if (!check(r)) return;
    toast.success(t("saved"));
    if (r.ok && r.id && !onCreate) router.push(`/admin/games/${competitionId}/play/${r.id}`);
  }
  const catPicker = (
    <div className="flex flex-wrap gap-2" data-testid="game-cats">
      {categories.map((c) => (
        <label key={c.id} className={cn("cursor-pointer rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ring-line", cats.includes(c.id) && "bg-primary text-white ring-primary")}>
          <input type="checkbox" className="sr-only" checked={cats.includes(c.id)} onChange={() => toggle(cats, c.id, setCats)} />{c.name}
        </label>
      ))}
    </div>
  );
  const num = (label: string, v: number, set: (n: number) => void, min: number, max: number) => (
    <Field label={label}><TextInput type="number" min={min} max={max} value={v} onChange={(e) => set(Math.min(max, Math.max(min, Number(e.target.value) || min)))} className="w-28" /></Field>
  );
  return (
    <div className="card space-y-4 p-4" data-testid="game-new">
      <div className="flex flex-wrap gap-2" role="tablist">
        {GAME_TYPES.map((g) => (
          <button key={g} type="button" role="tab" aria-selected={type === g} onClick={() => setType(g)} data-testid={`game-type-${g}`}
            className={cn("rounded-2xl px-4 py-2 font-display font-semibold ring-1 ring-line", type === g && "bg-primary text-white ring-primary")}>{tf(`type.${g}`)}</button>
        ))}
      </div>
      <p className="text-sm text-muted">{tf(`typeHint.${type}`)}</p>
      {type === "JEOPARDY" && (
        <div className="space-y-3">
          <p className="text-sm font-semibold">{t("new.categories")} ({cats.length}/6)</p>{catPicker}
          <div className="flex flex-wrap items-end gap-4">
            {num(t("new.rows"), rows, setRows, 1, 5)}{num(t("new.timer"), timer, setTimer, 0, 300)}
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={bonus} onChange={(e) => setBonus(e.target.checked)} />{t("new.bonus")}</label>
            <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={penalty} onChange={(e) => setPenalty(e.target.checked)} />{t("new.penalty")}</label>
          </div>
        </div>
      )}
      {type === "TUG" && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("new.teamA")}><select className={selectCls} value={a} onChange={(e) => setA(e.target.value)}>{teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            <Field label={t("new.teamB")}><select className={selectCls} value={b} onChange={(e) => setB(e.target.value)}>{teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
          </div>
          <div className="flex flex-wrap gap-4">{num(t("new.questions"), questions, setQuestions, 1, 50)}{num(t("new.steps"), steps, setSteps, 1, 15)}{num(t("new.timer"), timer, setTimer, 0, 300)}</div>
          <p className="text-sm font-semibold">{t("new.categoriesOpt")}</p>{catPicker}
        </div>
      )}
      {type === "RACE" && (
        <div className="space-y-3">
          <p className="text-sm font-semibold">{t("new.raceTeams")} ({raceTeams.length}/6)</p>
          <div className="flex flex-wrap gap-2">
            {teams.map((x) => (
              <label key={x.id} className={cn("cursor-pointer rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ring-line", raceTeams.includes(x.id) && "bg-primary text-white ring-primary")}>
                <input type="checkbox" className="sr-only" checked={raceTeams.includes(x.id)} onChange={() => toggle(raceTeams, x.id, setRaceTeams)} />{x.name}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap gap-4">{num(t("new.questions"), questions, setQuestions, 1, 60)}{num(t("new.finish"), finish, setFinish, 3, 40)}{num(t("new.timer"), timer, setTimer, 0, 300)}</div>
          <p className="text-sm font-semibold">{t("new.categoriesOpt")}</p>{catPicker}
        </div>
      )}
      {type === "WHEEL" && (
        <div className="space-y-3">
          <Field label={t("new.wheelSource")}>
            <select className={selectCls} value={source} onChange={(e) => setSource(e.target.value)} data-testid="game-wheel-source">
              {["TEAMS", "STUDENTS", "CATEGORIES", "PRIZES", "CUSTOM"].map((s) => <option key={s} value={s}>{tf(`wheelSource.${s}`)}</option>)}
            </select>
          </Field>
          {source === "CUSTOM" && <Field label={t("new.wheelCustom")}><textarea value={custom} onChange={(e) => setCustom(e.target.value)} rows={5} className={selectCls} data-testid="game-wheel-custom" /></Field>}
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={removeChosen} onChange={(e) => setRemoveChosen(e.target.checked)} />{t("new.removeChosen")}</label>
        </div>
      )}
      <Button onClick={create} loading={busy} data-testid="game-create"><Plus className="h-4 w-4" aria-hidden />{t("new.create")}</Button>
    </div>
  );
}
