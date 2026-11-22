"use client";

import { Hourglass, Loader2, Search, Swords, Trophy } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { acceptChallengeAction, cancelChallengeAction, createChallengeAction, declineChallengeAction, searchOpponentsAction } from "@/app/actions/duel";
import { EmptyState } from "@/components/admin/common";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { Link, useRouter } from "@/i18n/navigation";
import { CONTENT_LEVELS, MATERIAL_SKILLS } from "@/lib/learn-core";
import { cn } from "@/lib/utils";

interface Row { id: string; status: string; other: { id: string; name: string; avatarUrl: string | null }; mine: boolean; expiresAt: string; outcome: string | null; myScore: number | null; theirScore: number | null }
export interface DuelLists { incoming: Row[]; playing: Row[]; waiting: Row[]; history: Row[]; head2head: { name: string; wins: number; losses: number; draws: number }[]; won: number }
interface Found { id: string; name: string; avatarUrl: string | null; level: number; sameGroup: boolean }

export function DuelsTab({ lists, enabled }: { lists: DuelLists; enabled: boolean }) {
  const t = useTranslations("chl.duels");
  const te = useTranslations("duel");
  const tl = useTranslations("lrn");
  const locale = useLocale();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [level, setLevel] = useState("");
  const [skill, setSkill] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    setSearching(true);
    const id = window.setTimeout(async () => { setFound(await searchOpponentsAction(q)); setSearching(false); }, 250);
    return () => window.clearTimeout(id);
  }, [q, enabled]);

  const hoursLeft = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 3600_000));
  async function challenge(f: Found) {
    setBusy(f.id);
    const r = await createChallengeAction({ opponentId: f.id, level: level || null, skill: skill || null });
    setBusy(null);
    if (!r.ok) return void toast.error(te(`err_${r.code}` as never));
    router.push(`/challenges/duel/${r.id}` as never);
  }
  async function act(kind: "accept" | "decline" | "cancel", id: string) {
    setBusy(id);
    const r = await (kind === "accept" ? acceptChallengeAction(id) : kind === "decline" ? declineChallengeAction(id) : cancelChallengeAction(id));
    setBusy(null);
    if (!r.ok) return void toast.error(te(`err_${r.code}` as never));
    if (kind === "accept") router.push(`/challenges/duel/${id}` as never); else router.refresh();
  }
  const outcomeChip = (o: string | null) => o && <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", o === "win" ? "bg-mint/20 text-[#058a68] dark:text-mint" : o === "draw" ? "bg-sun/30 text-[#8a6100] dark:text-sun" : "bg-pink/15 text-pink")}>{te(`outcome_${o}` as never)}</span>;
  const person = (r: Row) => <span className="flex min-w-0 items-center gap-3"><UserAvatar name={r.other.name} url={r.other.avatarUrl} size={40} /><span className="truncate font-display font-semibold">{r.other.name}</span></span>;
  const date = new Intl.DateTimeFormat(locale === "uz" ? "uz-Latn-UZ" : locale === "ru" ? "ru-RU" : "en-GB", { dateStyle: "medium", timeZone: "Asia/Tashkent" });

  return (
    <div className="space-y-8" data-testid="duels-tab">
      <div className="card flex flex-wrap items-center gap-4 p-5" data-testid="duels-won"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-sun/30 text-[#8a6100]"><Trophy className="h-6 w-6" /></span><div><p className="font-display text-3xl font-bold" data-testid="duels-won-n">{lists.won}</p><p className="text-sm text-muted">{t("won")}</p></div>
        <p className="ml-auto max-w-sm text-sm text-muted">{t("rules")}</p></div>

      {lists.incoming.length > 0 && (
        <section data-testid="duels-incoming"><h2 className="mb-3 text-xl font-semibold">{t("incoming")} <span className="text-base font-normal text-muted">({lists.incoming.length})</span></h2>
          <ul className="space-y-2">{lists.incoming.map((r) => (
            <li key={r.id} className="card flex flex-wrap items-center gap-3 p-4" data-testid="incoming-row">{person(r)}<span className="text-sm text-muted">{t("hoursLeft", { n: hoursLeft(r.expiresAt) })}</span>
              <span className="ml-auto flex gap-2"><button type="button" disabled={busy === r.id} onClick={() => void act("accept", r.id)} data-testid="accept-duel" className="rounded-2xl bg-primary px-4 py-2 font-display font-semibold text-white shadow-clay">{t("accept")}</button>
                <button type="button" disabled={busy === r.id} onClick={() => void act("decline", r.id)} data-testid="decline-duel" className="rounded-2xl bg-surface-2 px-4 py-2 font-display font-semibold">{t("decline")}</button></span></li>))}</ul></section>
      )}
      {lists.playing.length > 0 && (
        <section><h2 className="mb-3 text-xl font-semibold">{t("playing")}</h2>
          <ul className="space-y-2">{lists.playing.map((r) => <li key={r.id} className="card flex flex-wrap items-center gap-3 p-4">{person(r)}<Link href={`/challenges/duel/${r.id}` as never} className="ml-auto rounded-2xl bg-primary px-4 py-2 font-display font-semibold text-white shadow-clay" data-testid="continue-duel">{t("continue")}</Link></li>)}</ul></section>
      )}
      {lists.waiting.length > 0 && (
        <section data-testid="duels-waiting"><h2 className="mb-3 text-xl font-semibold">{t("waiting")}</h2>
          <ul className="space-y-2">{lists.waiting.map((r) => (
            <li key={r.id} className="card flex flex-wrap items-center gap-3 p-4" data-testid="waiting-row">{person(r)}<span className="flex items-center gap-1 text-sm text-muted"><Hourglass className="h-4 w-4" />{r.mine ? t("waitingFor") : t("waitingYou")} · {t("hoursLeft", { n: hoursLeft(r.expiresAt) })}</span>
              <span className="ml-auto flex gap-2"><Link href={`/challenges/duel/${r.id}` as never} className="rounded-2xl bg-surface-2 px-4 py-2 font-display font-semibold">{t("open")}</Link>
                {r.mine && <button type="button" disabled={busy === r.id} onClick={() => void act("cancel", r.id)} className="rounded-2xl px-4 py-2 font-display font-semibold text-pink hover:bg-pink/10" data-testid="cancel-duel">{t("cancel")}</button>}</span></li>))}</ul></section>
      )}

      <section className="card p-5" data-testid="new-duel"><h2 className="mb-1 flex items-center gap-2 text-xl font-semibold"><Swords className="h-5 w-5 text-primary" />{t("new")}</h2>
        {!enabled ? <p className="text-muted" data-testid="duels-off">{t("off")}</p> : (
          <>
            <p className="mb-3 text-sm text-muted">{t("newHint")}</p>
            <div className="flex flex-wrap gap-3">
              <label className="flex min-w-0 flex-1 basis-56 items-center gap-2 rounded-2xl bg-surface-2 px-4 py-3 ring-1 ring-line focus-within:ring-4 focus-within:ring-primary/30"><Search className="h-5 w-5 shrink-0 text-muted" aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search")} aria-label={t("search")} data-testid="duel-search" className="w-full min-w-0 bg-transparent outline-none" /></label>
              <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label={t("level")} className="rounded-2xl bg-surface-2 px-3 py-3 ring-1 ring-line" data-testid="duel-level"><option value="">{t("level")}: {tl("any")}</option>{CONTENT_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</select>
              <select value={skill} onChange={(e) => setSkill(e.target.value)} aria-label={t("skill")} className="rounded-2xl bg-surface-2 px-3 py-3 ring-1 ring-line" data-testid="duel-skill"><option value="">{t("skill")}: {tl("any")}</option>{MATERIAL_SKILLS.map((s) => <option key={s} value={s}>{tl(`skill.${s}` as never)}</option>)}</select>
            </div>
            <ul className="mt-4 grid gap-2 sm:grid-cols-2" data-testid="duel-results">
              {found === null || searching && !found.length ? [0, 1].map((i) => <li key={i} className="h-16 animate-pulse rounded-2xl bg-surface-2" />) : found.length === 0 ? <li className="col-span-full text-muted">{t("noOne")}</li> : found.map((f) => (
                <li key={f.id} className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3" data-testid="duel-candidate"><UserAvatar name={f.name} url={f.avatarUrl} size={40} /><span className="min-w-0 flex-1"><span className="block truncate font-display font-semibold">{f.name}</span><span className="text-xs text-muted">{te("level")} {f.level}{f.sameGroup ? ` · ${t("sameGroup")}` : ""}</span></span>
                  <button type="button" disabled={busy === f.id} onClick={() => void challenge(f)} data-testid="challenge-btn" className="flex items-center gap-1 rounded-2xl bg-primary px-4 py-2 font-display text-sm font-semibold text-white shadow-clay">{busy === f.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Swords className="h-4 w-4" />}{t("challenge")}</button></li>))}
            </ul>
          </>
        )}
      </section>

      {lists.head2head.length > 0 && (
        <section data-testid="h2h"><h2 className="mb-3 text-xl font-semibold">{t("h2h")}</h2>
          <ul className="grid gap-2 sm:grid-cols-2">{lists.head2head.map((h) => <li key={h.name} className="card p-4 font-display font-semibold" data-testid="h2h-row">{t("record", { you: h.wins, them: h.losses, name: h.name })}{h.draws > 0 && <span className="ml-2 text-sm font-normal text-muted">{t("draws", { n: h.draws })}</span>}</li>)}</ul></section>
      )}
      <section data-testid="duels-history"><h2 className="mb-3 text-xl font-semibold">{t("history")}</h2>
        {lists.history.length === 0 ? <EmptyState compact title={t("historyEmpty")} text={t("historyEmptyText")} mood="happy" /> : (
          <ul className="space-y-2">{lists.history.map((r) => (
            <li key={r.id} className="card flex flex-wrap items-center gap-3 p-4" data-testid="history-row">{person(r)}{r.status === "COMPLETED" ? <>{outcomeChip(r.outcome)}<span className="font-display font-bold">{r.myScore}:{r.theirScore}</span></> : <span className="rounded-full bg-line px-2.5 py-0.5 text-xs font-bold text-muted">{te(`status_${r.status}` as never)}</span>}
              <span className="ml-auto text-sm text-muted">{date.format(new Date(r.expiresAt))}</span>{r.status === "COMPLETED" && <Link href={`/challenges/duel/${r.id}` as never} className="rounded-xl px-3 py-1.5 text-sm font-semibold text-primary hover:bg-primary/10" data-testid="open-duel">{t("open")}</Link>}</li>))}</ul>
        )}
      </section>
    </div>
  );
}
