"use client";

import { Play, Trash2, Flag } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { PageHeader, Section } from "@/components/admin/common";
import { Button } from "@/components/ui/Button";
import type { PlayData } from "./play/kit";
import { AwardForm } from "./CompetitionActions";
import { CompetitionForm } from "./CompetitionForm";
import { GameScreen } from "./GameScreen";
import { MatchCreator } from "./MatchCreator";
import { OfflineStatus } from "./OfflineStatus";
import { QuestionImport } from "./QuestionImport";
import { TeamBuilder } from "./TeamBuilder";
import * as d from "@/lib/offline-games/data";
import { refreshCounts, syncNow } from "@/lib/offline-games/sync";
import { getStore } from "@/lib/offline-games/store";
import { cn } from "@/lib/utils";

/**
 * The games section without the internet: competitions, teams, CSV import, the four games, prizes and results, all kept in this browser (IndexedDB)
 * and sent to the site by the sync queue as soon as the internet is back. It reads and writes only the browser's store, so a refresh is safe.
 * Screens are chosen by the URL hash (#/c/<competition>, #/c/<competition>/m/<game>) so the page itself is always the one cached copy.
 */
type Route = { c?: string; m?: string };
const parse = (h: string): Route => { const p = h.replace(/^#\/?/, "").split("/"); return p[0] === "c" && p[1] ? { c: p[1], m: p[2] === "m" ? p[3] : undefined } : {}; };
const go = (h: string) => { window.location.hash = h; };

export function OfflineApp({ locale }: { locale: string }) {
  const t = useTranslations("games");
  const tf = t as unknown as (key: string) => string;
  const store = getStore();
  const [route, setRoute] = useState<Route>({});
  const [snap, setSnap] = useState<d.Snapshot | null | undefined>(undefined);
  const [comps, setComps] = useState<d.LocalCompetition[]>([]);
  const [bank, setBank] = useState<Awaited<ReturnType<typeof d.getBank>>>({ categories: [], questions: [] });
  const [matches, setMatches] = useState<d.LocalMatch[]>([]);
  const [play, setPlay] = useState<(PlayData & { competitionId: string }) | null>(null);

  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current; // a slower, older load must never overwrite a newer one
    const r = parse(window.location.hash);
    const [sn, cs, bk, ms, pl] = await Promise.all([d.getSnapshot(store), d.listCompetitions(store), d.getBank(store), r.c ? d.listMatches(store, r.c) : Promise.resolve([]), r.m ? d.getPlayData(store, r.m) : Promise.resolve(null)]);
    if (mine !== seq.current) return;
    setRoute(r); setSnap(sn ?? null); setComps(cs); setBank(bk); setMatches(ms); setPlay(pl);
    void refreshCounts(store);
  }, [store]);
  useEffect(() => { void load(); window.addEventListener("hashchange", load); return () => window.removeEventListener("hashchange", load); }, [load]);

  const comp = route.c ? comps.find((c) => c.id === route.c) : undefined;
  const after = async () => { await load(); void syncNow(); };

  if (route.m && play) {
    const back = () => go(`#/c/${play.competitionId}`);
    return (
      <>
        <GameScreen key={play.id} data={play} adapter={{ back, save: (id, st) => d.saveMatchState(store, id, st), finish: async (id, st) => { const r = await d.finishMatch(store, id, st); void after(); return r; } }} />
        <span className="sr-only" data-testid="offline-play-ready" />
      </>
    );
  }
  const header = (title: string, subtitle?: string) => (
    <PageHeader title={title} subtitle={subtitle} back={route.c ? <a href="#/" className="text-sm font-semibold text-primary" data-testid="offline-back">← {t("offline.title")}</a> : <a href={`/${locale}/admin/games`} className="text-sm font-semibold text-primary">← {t("title")}</a>} />
  );

  if (snap === undefined) return null;
  if (!comp && route.c) return <div className="space-y-4">{header(t("offline.title"))}<p>{t("offline.notFound")}</p></div>;

  if (comp) {
    const finished = comp.status === "FINISHED", played = matches.some((m) => m.status === "FINISHED");
    const students = comp.teams.flatMap((x) => x.studentIds.map((id) => ({ id, name: snap?.students.find((s) => s.id === id)?.name ?? id })));
    const ranked = d.standings(comp, matches);
    return (
      <div className="space-y-6" data-testid="offline-comp">
        {header(comp.title, `${comp.date} · ${tf(`levels.${comp.level}`)} · ${tf(`status.${comp.status}`)} · ${comp.synced ? t("offline.synced") : t("offline.notSynced")}`)}
        <OfflineStatus locale={locale} />
        <div className="flex flex-wrap gap-2">
          {!finished && <Button type="button" variant="sun" disabled={!played || comp.teams.length < 2} onClick={async () => { await d.finishCompetition(store, comp.id); await after(); }} data-testid="game-finish"><Flag className="h-4 w-4" aria-hidden />{t("comp.finish")}</Button>}
          {!comp.synced && <Button type="button" variant="ghost" onClick={async () => { await d.deleteCompetition(store, comp.id); go("#/"); }} data-testid="game-delete"><Trash2 className="h-4 w-4" aria-hidden />{t("delete")}</Button>}
        </div>
        <Section title={t("teams.title")}>
          <TeamBuilder competitionId={comp.id} locked={finished || played}
            groups={snap?.groups ?? []} students={snap?.students ?? []}
            initial={comp.teams.map((x) => ({ name: x.name, color: x.color, startScore: x.startScore, sourceGroupId: x.sourceGroupId, studentIds: x.studentIds }))}
            onSave={async (teams) => { const r = await d.saveTeams(store, comp.id, teams); await after(); return r.ok ? { ok: true } : r; }} />
        </Section>
        {!finished && comp.teams.length >= 2 && (
          <Section title={t("new.title")}>
            <MatchCreator competitionId={comp.id} teams={comp.teams.map((x) => ({ id: x.id, name: x.name }))} categories={bank.categories}
              onCreate={async (cfg) => { const r = await d.createMatch(store, comp.id, cfg); if (r.ok) go(`#/c/${comp.id}/m/${r.id}`); return r; }} />
          </Section>
        )}
        {matches.length > 0 && (
          <Section title={t("games")}>
            <ul className="grid gap-3 sm:grid-cols-2" data-testid="game-matches">
              {matches.map((m) => (
                <li key={m.id} className="card flex items-center justify-between gap-3 p-4">
                  <span className="font-display font-bold">{tf(`type.${m.type}`)} <span className="text-sm font-normal text-muted">· {tf(`matchStatus.${m.status}`)}</span></span>
                  {m.status !== "FINISHED" && <a href={`#/c/${comp.id}/m/${m.id}`} className="inline-flex items-center gap-2 rounded-2xl bg-primary px-4 py-2 font-bold text-white" data-testid={`game-open-${m.id}`}><Play className="h-4 w-4" aria-hidden />{t("play.open")}</a>}
                </li>
              ))}
            </ul>
          </Section>
        )}
        {comp.teams.length >= 2 && (
          <Section title={t("prizes.title")}>
            {comp.awards.length > 0 && <ul className="mb-3 flex flex-wrap gap-2" data-testid="game-awards">{comp.awards.map((a) => <li key={a.id} className="rounded-full bg-surface px-4 py-2 font-semibold shadow-soft">🎁 {a.prizeName} → {a.studentId ? students.find((s) => s.id === a.studentId)?.name : comp.teams.find((x) => x.id === a.teamId)?.name}</li>)}</ul>}
            <AwardForm competitionId={comp.id} prizes={snap?.prizes ?? []} teams={comp.teams.map((x) => ({ id: x.id, name: x.name }))} students={students}
              onGive={async (name, to) => { const r = await d.awardPrize(store, comp.id, name, to); await after(); return r; }} />
          </Section>
        )}
        {comp.teams.length >= 2 && (
          <Section title={t("result.games")}>
            <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="offline-standings">
              {ranked.map((r) => { const tm = comp.teams.find((x) => x.id === r.id)!; return (
                <li key={r.id} className={cn("card space-y-1 border-t-8 p-4")} style={{ borderTopColor: tm.color }}>
                  <span className="font-display text-lg font-bold">{r.rank}. {tm.name}</span> {r.isWinner && finished && <b>🏆 {t("result.winner")}</b>}
                  <p className="font-display text-3xl font-extrabold" data-testid="offline-score">{r.score}</p>
                </li>); })}
            </ol>
          </Section>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="offline-home">
      {header(t("offline.title"), t("offline.subtitle"))}
      <OfflineStatus locale={locale} />
      {!snap && <p role="alert" className="rounded-xl bg-sun/25 p-3 font-semibold" data-testid="offline-no-snapshot">{t("offline.noSnapshot")}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <QuestionImport runner={(csv, commit) => d.importLocal(store, csv, commit) as never} onDone={() => void after()} />
        <span className="text-sm text-muted" data-testid="offline-bank">{t("offline.bank", { n: bank.questions.length })}</span>
      </div>
      <section className="card p-5"><h2 className="mb-3 font-display text-lg font-bold">{t("comp.new")}</h2>
        <CompetitionForm onCreate={async (v) => { const r = await d.createCompetition(store, v); if (r && "id" in r) { go(`#/c/${r.id}`); return { ok: true, id: r.id }; } return r as { ok: false; code: string }; }} /></section>
      {comps.length === 0 ? <p className="text-muted">{t("comp.emptyTitle")}</p> : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="game-comp-list">
          {comps.map((c) => (
            <li key={c.id}><a href={`#/c/${c.id}`} className="card flex h-full flex-col gap-1 p-4 hover:shadow-lift" data-testid={`game-comp-${c.id}`}>
              <span className="font-display text-lg font-bold">{c.title}</span>
              <span className="text-sm text-muted">{c.date} · {tf(`levels.${c.level}`)}</span>
              <span className="text-sm">{tf(`status.${c.status}`)} · {c.synced ? t("offline.synced") : t("offline.notSynced")}</span>
            </a></li>
          ))}
        </ul>
      )}
    </div>
  );
}
