"use client";

import { Dices, Plus, Trash2, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { saveTeamsAction } from "@/app/actions/games";
import { TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import { TEAM_COLORS, checkTeams, splitRandom } from "@/lib/game-core";
import { cn } from "@/lib/utils";
import { selectCls, useGameToast } from "./shared";

interface Student { id: string; name: string; group: string; groupId: string }
interface Group { id: string; name: string; studentIds: string[] }
interface Team { name: string; color: string; startScore: number; sourceGroupId: string | null; studentIds: string[] }

/**
 * Teams of a competition. A: from existing groups (group name = team name, its students come along). B: new teams (count, pick students from any
 * group, random split, names editable). One student is in one team only: the screen refuses a second team and the server checks again.
 */
/** `onSave` = the offline app (saves in the browser); without it the server action is used. */
export function TeamBuilder({ competitionId, groups, students, initial, locked, onSave }: { competitionId: string; groups: Group[]; students: Student[]; initial: Team[]; locked: boolean; onSave?: (teams: Team[]) => Promise<{ ok: boolean; code?: string }> }) {
  const t = useTranslations("games");
  const router = useRouter();
  const check = useGameToast();
  const [teams, setTeams] = useState<Team[]>(initial);
  const [pickedGroups, setPickedGroups] = useState<string[]>([]);
  const [count, setCount] = useState(3);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const byId = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const taken = new Map(teams.flatMap((tm, i) => tm.studentIds.map((id) => [id, i] as const)));

  function fromGroups() {
    const chosen = groups.filter((g) => pickedGroups.includes(g.id));
    if (chosen.length < 2) { toast.error(t("teams.pickTwoGroups")); return; }
    const seen = new Set<string>();
    setTeams(chosen.map((g, i) => ({
      name: g.name, color: TEAM_COLORS[i % TEAM_COLORS.length]!, startScore: 0, sourceGroupId: g.id,
      studentIds: g.studentIds.filter((id) => { if (seen.has(id)) return false; seen.add(id); return true; }), // a student in two groups stays in the first team
    })));
  }
  function emptyTeams() {
    const n = Math.min(9, Math.max(2, count));
    setTeams(Array.from({ length: n }, (_, i) => ({ name: `${t("teams.team")} ${i + 1}`, color: TEAM_COLORS[i % TEAM_COLORS.length]!, startScore: 0, sourceGroupId: null, studentIds: [] })));
  }
  function randomSplit() {
    if (teams.length < 2) { toast.error(t("teams.makeFirst")); return; }
    if (picked.length < teams.length) { toast.error(t("teams.pickFirst")); return; } // never the whole center by accident
    const pool = picked;
    const parts = splitRandom(pool, teams.length);
    setTeams(teams.map((tm, i) => ({ ...tm, sourceGroupId: null, studentIds: parts[i] ?? [] })));
    setPicked([]);
  }
  const patch = (i: number, p: Partial<Team>) => setTeams(teams.map((tm, k) => (k === i ? { ...tm, ...p } : tm)));
  function assign(studentId: string, to: string) {
    const target = to === "" ? -1 : Number(to);
    setTeams(teams.map((tm, k) => ({ ...tm, studentIds: [...tm.studentIds.filter((x) => x !== studentId), ...(k === target ? [studentId] : [])] })));
  }
  async function save() {
    const bad = checkTeams(teams);
    if (bad) { toast.error(t(`err.${bad}` as never)); return; }
    setBusy(true);
    const r = onSave ? await onSave(teams) : await saveTeamsAction(competitionId, teams);
    setBusy(false);
    if (check(r)) { toast.success(t("saved")); if (!onSave) router.refresh(); }
  }

  if (locked) return <p className="text-sm text-muted">{t("teams.locked")}</p>;
  return (
    <div className="space-y-5" data-testid="game-teams">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card space-y-3 p-4">
          <h3 className="font-display font-semibold">{t("teams.fromGroups")}</h3>
          <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto">
            {groups.map((g) => (
              <label key={g.id} className={cn("cursor-pointer rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ring-line", pickedGroups.includes(g.id) && "bg-primary text-white ring-primary")}>
                <input type="checkbox" className="sr-only" checked={pickedGroups.includes(g.id)} onChange={() => setPickedGroups(pickedGroups.includes(g.id) ? pickedGroups.filter((x) => x !== g.id) : [...pickedGroups, g.id])} />
                {g.name} · {g.studentIds.length}
              </label>
            ))}
          </div>
          <Button type="button" variant="ghost" onClick={fromGroups} data-testid="game-teams-groups"><Users className="h-4 w-4" aria-hidden />{t("teams.useGroups")}</Button>
        </div>
        <div className="card space-y-3 p-4">
          <h3 className="font-display font-semibold">{t("teams.newTeams")}</h3>
          <div className="flex items-end gap-2">
            <label className="text-sm font-semibold">{t("teams.count")}<TextInput type="number" min={2} max={9} value={count} onChange={(e) => setCount(Number(e.target.value))} className="mt-1 w-24" data-testid="game-teams-count" /></label>
            <Button type="button" variant="ghost" onClick={emptyTeams} data-testid="game-teams-make"><Plus className="h-4 w-4" aria-hidden />{t("teams.make")}</Button>
          </div>
          <p className="text-sm text-muted">{t("teams.splitHint", { n: picked.length })}</p>
          <Button type="button" variant="sun" onClick={randomSplit} data-testid="game-teams-random"><Dices className="h-4 w-4" aria-hidden />{t("teams.random")}</Button>
        </div>
      </div>

      {teams.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {teams.map((tm, i) => (
            <div key={i} className="card space-y-3 border-t-8 p-4" style={{ borderTopColor: tm.color }} data-testid={`game-team-${i}`}>
              <div className="flex items-center gap-2">
                <input type="color" aria-label={t("teams.color")} value={tm.color} onChange={(e) => patch(i, { color: e.target.value })} className="h-10 w-10 shrink-0 cursor-pointer rounded-xl bg-transparent" />
                <TextInput value={tm.name} maxLength={40} onChange={(e) => patch(i, { name: e.target.value })} aria-label={t("teams.name")} />
                <button type="button" aria-label={t("teams.remove")} onClick={() => setTeams(teams.filter((_, k) => k !== i))} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-pink hover:bg-pink/10"><Trash2 className="h-4 w-4" /></button>
              </div>
              <label className="block text-sm font-semibold">{t("teams.start")}<TextInput type="number" value={tm.startScore} onChange={(e) => patch(i, { startScore: Math.trunc(Number(e.target.value)) || 0 })} className="mt-1 w-32" /></label>
              <ul className="max-h-40 space-y-1 overflow-y-auto text-sm">
                {tm.studentIds.map((id) => (
                  <li key={id} className="flex items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-1.5">
                    <span className="truncate">{byId.get(id)?.name ?? id}</span>
                    <button type="button" className="text-xs font-bold text-pink" onClick={() => assign(id, "")}>×</button>
                  </li>
                ))}
                {tm.studentIds.length === 0 && <li className="text-muted">{t("teams.noStudents")}</li>}
              </ul>
              <p className="text-xs font-bold text-muted">{tm.studentIds.length} {t("teams.students")}</p>
            </div>
          ))}
        </div>
      )}

      {teams.length > 0 && (
        <details className="card p-4" open={teams.every((x) => x.studentIds.length === 0)}>
          <summary className="cursor-pointer font-display font-semibold">{t("teams.pickStudents")} ({students.length})</summary>
          <ul className="mt-3 grid max-h-96 gap-1.5 overflow-y-auto sm:grid-cols-2 xl:grid-cols-3" data-testid="game-students">
            {students.map((s) => (
              <li key={s.id} className="flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-1.5 text-sm">
                <input type="checkbox" aria-label={s.name} checked={picked.includes(s.id)} onChange={() => setPicked(picked.includes(s.id) ? picked.filter((x) => x !== s.id) : [...picked, s.id])} />
                <span className="min-w-0 flex-1 truncate">{s.name}<span className="ml-1 text-xs text-muted">{s.group}</span></span>
                <select aria-label={t("teams.team")} className="rounded-lg bg-surface px-1 py-0.5 text-xs ring-1 ring-line" value={taken.has(s.id) ? String(taken.get(s.id)) : ""} onChange={(e) => assign(s.id, e.target.value)}>
                  <option value="">—</option>
                  {teams.map((tm, k) => <option key={k} value={k}>{tm.name}</option>)}
                </select>
              </li>
            ))}
          </ul>
        </details>
      )}
      {teams.length > 0 && <Button onClick={save} loading={busy} data-testid="game-teams-save">{t("teams.save")}</Button>}
    </div>
  );
}
