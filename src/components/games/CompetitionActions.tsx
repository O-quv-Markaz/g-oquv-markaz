"use client";

import { Flag, Gift, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { awardPrizeAction, deleteCompetitionAction, finishCompetitionAction } from "@/app/actions/games";
import { ConfirmDialog } from "@/components/admin/common";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import { selectCls, useGameToast } from "./shared";

/** Finish (stores places and winners) or delete a competition. */
export function CompetitionActions({ id, status, canFinish }: { id: string; status: string; canFinish: boolean }) {
  const t = useTranslations("games");
  const router = useRouter();
  const check = useGameToast();
  const [ask, setAsk] = useState<"finish" | "delete" | null>(null);
  return (
    <div className="flex flex-wrap gap-2">
      {status !== "FINISHED" && <Button type="button" variant="sun" disabled={!canFinish} onClick={() => setAsk("finish")} data-testid="game-finish"><Flag className="h-4 w-4" aria-hidden />{t("comp.finish")}</Button>}
      <Button type="button" variant="ghost" onClick={() => setAsk("delete")} data-testid="game-delete"><Trash2 className="h-4 w-4" aria-hidden />{t("delete")}</Button>
      <ConfirmDialog open={ask === "finish"} title={t("comp.finishTitle")} text={t("comp.finishText")} confirmLabel={t("comp.finish")} onClose={() => setAsk(null)}
        onConfirm={async () => { const r = await finishCompetitionAction(id); setAsk(null); if (check(r)) { toast.success(t("comp.finished")); router.refresh(); } }} />
      <ConfirmDialog open={ask === "delete"} title={t("comp.deleteTitle")} text={t("comp.deleteText")} confirmLabel={t("delete")} danger onClose={() => setAsk(null)}
        onConfirm={async () => { const r = await deleteCompetitionAction(id); setAsk(null); if (check(r)) router.push("/admin/games"); }} />
    </div>
  );
}

/** A prize for a team, or for one student of the competition. */
export function AwardForm({ competitionId, prizes, teams, students, onGive }: { competitionId: string; prizes: string[]; teams: { id: string; name: string }[]; students: { id: string; name: string }[]; onGive?: (prize: string, to: { teamId?: string; studentId?: string }) => Promise<{ ok: boolean; code?: string }> }) {
  const t = useTranslations("games");
  const router = useRouter();
  const check = useGameToast();
  const [prize, setPrize] = useState(prizes[0] ?? ""), [to, setTo] = useState(teams[0] ? `t:${teams[0].id}` : "");
  async function give() {
    const [kind, id] = to.split(":") as ["t" | "s", string];
    const to2 = kind === "t" ? { teamId: id } : { studentId: id };
    const r = onGive ? await onGive(prize, to2) : await awardPrizeAction(competitionId, prize, to2);
    if (check(r)) { toast.success(t("saved")); if (!onGive) router.refresh(); }
  }
  return (
    <div className="flex flex-wrap items-end gap-2" data-testid="game-award">
      <label className="text-sm font-semibold">{t("prizes.prize")}
        <input list="game-prize-list" value={prize} onChange={(e) => setPrize(e.target.value)} className={`${selectCls} mt-1`} data-testid="game-award-prize" />
        <datalist id="game-prize-list">{prizes.map((p) => <option key={p} value={p} />)}</datalist>
      </label>
      <label className="text-sm font-semibold">{t("prizes.to")}
        <select className={`${selectCls} mt-1`} value={to} onChange={(e) => setTo(e.target.value)} data-testid="game-award-to">
          <optgroup label={t("prizes.teams")}>{teams.map((x) => <option key={x.id} value={`t:${x.id}`}>{x.name}</option>)}</optgroup>
          <optgroup label={t("prizes.students")}>{students.map((x) => <option key={x.id} value={`s:${x.id}`}>{x.name}</option>)}</optgroup>
        </select>
      </label>
      <Button type="button" variant="ghost" onClick={give} data-testid="game-award-give"><Gift className="h-4 w-4" aria-hidden />{t("prizes.give")}</Button>
    </div>
  );
}
