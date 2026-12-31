"use client";

import { ArrowLeft, Maximize2, Minimize2, Volume2, VolumeX } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { finishMatchAction, saveMatchStateAction } from "@/app/actions/games";
import { useRouter } from "@/i18n/navigation";
import { Jeopardy } from "./play/Jeopardy";
import type { PlayData } from "./play/kit";
import { Race } from "./play/Race";
import { setSoundOn, soundOn } from "./play/sound";
import { Tug } from "./play/Tug";
import { Wheel } from "./play/Wheel";

/**
 * The projector screen: covers the whole window, big type, fullscreen button, sound switch (off by default).
 * Space = reveal / spin, 1-9 = team, 0 = nobody, Esc = back, F = fullscreen. The state is saved after every move, so a refresh keeps the game.
 */
export interface GameAdapter { save: (id: string, state: Record<string, unknown>) => Promise<unknown>; finish: (id: string, state: Record<string, unknown>) => Promise<{ ok: boolean; code?: string }>; back: () => void }
/** `adapter` = the offline app (IndexedDB instead of the server, its own "back"); without it the screen works online as before. */
export function GameScreen({ data, adapter }: { data: PlayData; adapter?: GameAdapter }) {
  const t = useTranslations("games");
  const tf = t as unknown as (key: string) => string;
  const router = useRouter();
  const root = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<Record<string, unknown>>(data.state);
  const [full, setFull] = useState(false), [sound, setSound] = useState(false), [finishing, setFinishing] = useState(false);
  const back = `/admin/games/${data.competition.id}` as const;
  const goBack = () => (adapter ? adapter.back() : router.push(back));
  const finished = data.status === "FINISHED";
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(state);
  latest.current = state;

  useEffect(() => { setSound(soundOn()); }, []);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (e.key === "Escape" && !document.fullscreenElement) goBack();
      if (e.key.toLowerCase() === "f" && !e.ctrlKey && !e.metaKey) toggleFull();
    };
    const onFs = () => setFull(!!document.fullscreenElement);
    window.addEventListener("keydown", on); document.addEventListener("fullscreenchange", onFs);
    return () => { window.removeEventListener("keydown", on); document.removeEventListener("fullscreenchange", onFs); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function toggleFull() {
    if (document.fullscreenElement) void document.exitFullscreen(); else void root.current?.requestFullscreen?.().catch(() => toast.error(t("play.noFullscreen")));
  }
  function update(next: unknown) {
    const s = next as Record<string, unknown>;
    setState(s);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { void (adapter ? adapter.save(data.id, latest.current) : saveMatchStateAction(data.id, latest.current)); }, 400);
  }
  async function finish() {
    setFinishing(true);
    clearTimeout(saveTimer.current);
    const r = adapter ? await adapter.finish(data.id, latest.current) : await finishMatchAction(data.id, latest.current);
    setFinishing(false);
    if (!r.ok) { toast.error(tf(`err.${r.code}`)); return; }
    toast.success(t("play.finished"));
    if (document.fullscreenElement) void document.exitFullscreen();
    goBack();
  }
  const props = { data, state: state as never, update: update as never, finish, finishing };
  return (
    <div ref={root} className="g-fade fixed inset-0 z-[70] flex flex-col overflow-hidden bg-gradient-to-br from-[#1c1560] via-[#2a1f86] to-[#0b3c5d] p-4 text-white sm:p-6" data-testid="game-screen" data-type={data.type}>
      <header className="mb-4 flex shrink-0 items-center gap-3">
        <button type="button" onClick={goBack} aria-label={t("play.back")} className="inline-flex items-center gap-2 rounded-2xl bg-white/15 px-4 py-2 font-bold hover:bg-white/25" data-testid="game-back"><ArrowLeft className="h-5 w-5" aria-hidden /><span className="hidden sm:inline">{t("play.back")} <kbd className="rounded bg-white/20 px-1.5 text-xs">Esc</kbd></span></button>
        <h1 className="min-w-0 flex-1 truncate text-center font-display text-xl font-extrabold sm:text-2xl">{data.competition.title} · {tf(`type.${data.type}`)}</h1>
        <button type="button" onClick={() => { setSound(!sound); setSoundOn(!sound); }} aria-pressed={sound} aria-label={sound ? t("play.soundOff") : t("play.soundOn")} className="grid h-11 w-11 place-items-center rounded-2xl bg-white/15 hover:bg-white/25" data-testid="game-sound">{sound ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}</button>
        <button type="button" onClick={toggleFull} aria-label={t("play.fullscreen")} className="grid h-11 w-11 place-items-center rounded-2xl bg-white/15 hover:bg-white/25" data-testid="game-fullscreen">{full ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}</button>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        {finished ? <p className="grid h-full place-items-center text-3xl font-bold">{t("play.alreadyFinished")}</p>
          : data.type === "JEOPARDY" ? <Jeopardy {...props} />
          : data.type === "TUG" ? <Tug {...props} />
          : data.type === "RACE" ? <Race {...props} />
          : <Wheel {...props} />}
      </main>
    </div>
  );
}
