"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { createCompetitionAction, updateCompetitionAction } from "@/app/actions/games";
import { Field, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import { LEVELS } from "@/lib/game-core";
import { selectCls, useGameToast } from "./shared";

/** Create (no id) or edit a competition: name, date, description and the level its questions come from. */
export function CompetitionForm({ id, initial, onDone, onCreate }: { id?: string; initial?: { title: string; date: string; description: string; level: string }; onDone?: () => void; onCreate?: (v: { title: string; date: string; description: string; level: string }) => Promise<{ ok: boolean; code?: string; id?: string }> }) {
  const t = useTranslations("games");
  const tf = t as unknown as (key: string) => string;
  const router = useRouter();
  const check = useGameToast();
  const [v, setV] = useState(initial ?? { title: "", date: new Date().toISOString().slice(0, 10), description: "", level: "BEGINNER" });
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = onCreate ? await onCreate(v) : id ? await updateCompetitionAction(id, v) : await createCompetitionAction(v);
    setBusy(false);
    if (!check(r)) return;
    toast.success(t("saved"));
    if (onCreate) { onDone?.(); return; }
    if (!id && r.ok && r.id) router.push(`/admin/games/${r.id}`); else { router.refresh(); onDone?.(); }
  }
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" data-testid="game-comp-form">
      <Field label={t("comp.title")} htmlFor="gc-title"><TextInput id="gc-title" value={v.title} maxLength={120} required onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
      <Field label={t("comp.date")} htmlFor="gc-date"><TextInput id="gc-date" type="date" value={v.date} required onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>
      <Field label={t("comp.level")} htmlFor="gc-level" hint={t("comp.levelHint")}>
        <select id="gc-level" className={selectCls} value={v.level} onChange={(e) => setV({ ...v, level: e.target.value })}>
          {LEVELS.map((l) => <option key={l} value={l}>{tf(`levels.${l}`)}</option>)}
        </select>
      </Field>
      <Field label={t("comp.description")} htmlFor="gc-desc" optional><TextInput id="gc-desc" value={v.description} maxLength={1000} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
      <div className="sm:col-span-2"><Button type="submit" loading={busy} data-testid="game-comp-save">{id ? t("save") : t("comp.create")}</Button></div>
    </form>
  );
}
