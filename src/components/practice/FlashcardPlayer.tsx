"use client";

import { AnimatePresence, motion, useMotionValue, useTransform } from "framer-motion";
import { ArrowLeft, Check, Layers, RotateCcw, Volume2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { reviewCardAction, startFlashcardsAction } from "@/app/actions/practice";
import { EmptyState } from "@/components/admin/common";
import { Mascot } from "@/components/brand/Mascot";
import { ProgressBar } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import type { Card } from "@/lib/practice-db";
import type { Rating } from "@/lib/practice-core";
import { emitXp } from "@/lib/xp-client";
import { cn } from "@/lib/utils";
import { useSpeech } from "./speech";

export interface DeckInfo { key: string; title: string; due: number; fresh: number; total: number; lessons?: { key: string; title: string; due: number; fresh: number; total: number }[] }

export function FlashcardPlayer({ decks, initialDeck }: { decks: DeckInfo[]; initialDeck?: string }) {
  const t = useTranslations("practice.fc");
  const [phase, setPhase] = useState<"choose" | "play" | "done">("choose");
  const [cards, setCards] = useState<Card[]>([]);
  const [i, setI] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stats, setStats] = useState({ again: 0, almost: 0, good: 0, xp: 0 });
  const last = useRef({ level: 0, leveledUp: false });
  const { supported, speak } = useSpeech();

  const start = useCallback(async (deck: string) => {
    setBusy(true);
    const r = await startFlashcardsAction(deck);
    setBusy(false);
    if (!r.ok) return void toast.error(t(r.code === "rateLimited" ? "slowDown" : "startError"));
    if (r.cards.length === 0) return void toast.info(t("nothingHere"));
    setCards(r.cards); setI(0); setFlipped(false); setStats({ again: 0, almost: 0, good: 0, xp: 0 }); last.current = { level: 0, leveledUp: false }; setPhase("play");
  }, [t]);
  useEffect(() => { if (initialDeck) void start(initialDeck); }, [initialDeck, start]);

  const rate = useCallback(async (rating: Rating) => {
    const card = cards[i];
    if (!card || busy || !flipped) return;
    setBusy(true);
    const r = await reviewCardAction({ id: card.id, rating });
    setBusy(false);
    if (!r.ok && r.code !== "notDue") return void toast.error(t(r.code === "rateLimited" ? "slowDown" : "reviewError"));
    if (r.ok) {
      setStats((s) => ({ ...s, [rating]: s[rating] + 1, xp: s.xp + r.xp }));
      if (r.xp > 0) last.current = { level: r.level, leveledUp: last.current.leveledUp || r.leveledUp };
    }
    if (i + 1 >= cards.length) { setPhase("done"); } else { setI(i + 1); setFlipped(false); }
  }, [cards, i, busy, flipped, t]);

  // one XP chip for the whole session (a level-up inside it still celebrates)
  useEffect(() => { if (phase === "done" && stats.xp > 0) emitXp({ awarded: stats.xp, level: last.current.level, leveledUp: last.current.leveledUp }); }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (phase !== "play") return;
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea,button,a")) { if (e.key !== "1" && e.key !== "2" && e.key !== "3") return; }
      if (e.key === " ") { e.preventDefault(); setFlipped((f) => !f); }
      else if (e.key === "1") void rate("again");
      else if (e.key === "2") void rate("almost");
      else if (e.key === "3") void rate("good");
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [phase, rate]);

  if (phase === "choose") return <DeckChooser decks={decks} busy={busy} onStart={start} />;
  if (phase === "done") {
    const total = stats.again + stats.almost + stats.good;
    return (
      <div className="card mx-auto max-w-md p-8 text-center" data-testid="fc-summary">
        <Mascot size={150} mood="celebrate" className="mx-auto" />
        <h2 className="mt-2 text-2xl font-bold">{t("doneTitle")}</h2>
        <p className="text-muted">{t("doneText", { n: total })}</p>
        <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
          {(["again", "almost", "good"] as const).map((k) => <div key={k} className="rounded-2xl bg-surface-2 p-3"><dd className="font-display text-2xl font-bold" data-testid={`sum-${k}`}>{stats[k]}</dd><dt className="text-xs text-muted">{t(`rate_${k}`)}</dt></div>)}
        </dl>
        <p className="mt-4 font-display text-lg font-semibold text-[#8a6100] dark:text-sun" data-testid="fc-xp">{t("xpEarned", { n: stats.xp })}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => setPhase("choose")} className="rounded-2xl bg-primary px-5 py-3 font-display font-semibold text-white shadow-clay"><RotateCcw className="mr-2 inline h-4 w-4" />{t("again")}</button>
          <Link href="/practice" className="rounded-2xl bg-surface-2 px-5 py-3 font-display font-semibold">{t("backToHub")}</Link>
        </div>
      </div>
    );
  }
  const card = cards[i]!;
  return (
    <div className="mx-auto max-w-xl space-y-4" data-testid="fc-session">
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => setPhase("choose")} aria-label={t("quit")} className="grid h-10 w-10 place-items-center rounded-2xl bg-surface shadow-soft"><ArrowLeft className="h-5 w-5" /></button>
        <ProgressBar value={Math.round((i / cards.length) * 100)} className="h-3 flex-1" />
        <span className="font-display font-semibold" data-testid="fc-count">{i + 1}/{cards.length}</span>
      </div>
      <SwipeCard key={card.id} card={card} flipped={flipped} onFlip={() => setFlipped((f) => !f)} onSwipe={(d) => void rate(d === "right" ? "good" : "again")} speak={supported ? speak : undefined} />
      <p className="text-center text-sm text-muted">{flipped ? t("rateHint") : t("flipHint")}</p>
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {([["again", X, "bg-pink/15 text-pink", "1"], ["almost", Layers, "bg-sun/25 text-[#8a6100] dark:text-sun", "2"], ["good", Check, "bg-mint/25 text-[#058a68] dark:text-mint", "3"]] as const).map(([k, Icon, cls, key]) => (
          <button key={k} type="button" disabled={!flipped || busy} onClick={() => void rate(k)} data-testid={`rate-${k}`}
            className={cn("flex flex-col items-center gap-1 rounded-2xl px-2 py-3 font-display font-semibold transition-transform enabled:hover:scale-[1.03] disabled:opacity-40", cls)}>
            <Icon className="h-5 w-5" aria-hidden /><span className="text-sm">{t(`rate_${k}`)}</span><kbd className="hidden rounded bg-white/60 px-1.5 text-xs sm:block dark:bg-black/30">{key}</kbd>
          </button>
        ))}
      </div>
    </div>
  );
}

function SwipeCard({ card, flipped, onFlip, onSwipe, speak }: { card: Card; flipped: boolean; onFlip: () => void; onSwipe: (d: "left" | "right") => void; speak?: (s: string) => void }) {
  const t = useTranslations("practice.fc");
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-200, 200], [-10, 10]);
  return (
    <motion.div style={{ x, rotate, perspective: 1200 }} drag="x" dragSnapToOrigin dragElastic={0.7} dragConstraints={{ left: 0, right: 0 }}
      onDragEnd={(_, info) => { if (flipped && Math.abs(info.offset.x) > 110) onSwipe(info.offset.x > 0 ? "right" : "left"); }}
      initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} className="touch-pan-y select-none">
      <button type="button" onClick={onFlip} aria-label={t("flip")} data-testid="fc-card" data-flipped={flipped}
        className="relative block h-72 w-full [transform-style:preserve-3d] sm:h-80" style={{ transition: "transform 0.5s cubic-bezier(.22,1,.36,1)", transform: flipped ? "rotateY(180deg)" : "none" }}>
        <span className="absolute inset-0 grid place-items-center rounded-tile bg-surface p-6 shadow-lift [backface-visibility:hidden]">
          <span className="text-center"><span className="block font-display text-4xl font-bold sm:text-5xl" data-testid="fc-front">{card.word}</span>
            {card.isNew && <span className="mt-3 inline-block rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">{t("new")}</span>}</span>
        </span>
        <span className="absolute inset-0 grid place-items-center rounded-tile bg-gradient-to-b from-primary/15 to-surface p-6 text-center shadow-lift ring-1 ring-primary/30 [backface-visibility:hidden]" style={{ transform: "rotateY(180deg)" }}>
          <span><span className="block font-display text-3xl font-bold sm:text-4xl" data-testid="fc-back">{card.translation}</span>
            {card.example && <span className="mt-4 block text-muted italic">“{card.example}”</span>}</span>
        </span>
      </button>
      {speak && <button type="button" onClick={() => speak(card.word)} aria-label={t("listen")} data-testid="fc-speak" className="mx-auto mt-3 flex items-center gap-2 rounded-2xl bg-surface px-4 py-2 font-display font-semibold shadow-soft"><Volume2 className="h-5 w-5 text-primary" />{t("listen")}</button>}
    </motion.div>
  );
}

function DeckRow({ k, title, due, fresh, strong, busy, onStart, t }: { k: string; title: string; due: number; fresh: number; strong?: boolean; busy: boolean; onStart: (k: string) => void; t: (k: string, v?: Record<string, number>) => string }) {
return (
  <button type="button" disabled={busy || due + fresh === 0} onClick={() => onStart(k)} data-testid={`deck-${k}`}
    className={cn("card flex w-full items-center gap-3 p-4 text-left transition-shadow enabled:hover:shadow-lift disabled:opacity-50", strong && "ring-2 ring-primary/40")}>
    <span className="min-w-0 flex-1"><span className="block truncate font-display font-semibold">{title}</span><span className="text-sm text-muted">{t("deckCounts", { due, fresh })}</span></span>
    <span className="rounded-2xl bg-primary px-4 py-2 font-display text-sm font-semibold text-white">{t("start")}</span>
  </button>
)
}

function DeckChooser({ decks, busy, onStart }: { decks: DeckInfo[]; busy: boolean; onStart: (k: string) => void }) {
  const t = useTranslations("practice.fc");
  const [open, setOpen] = useState<string | null>(null);
  const all = decks[0];
  if (!all || all.total === 0) return <EmptyState title={t("emptyTitle")} text={t("emptyText")} action={<Link href="/learn" className="rounded-2xl bg-primary px-5 py-3 font-display font-semibold text-white shadow-clay">{t("goLearn")}</Link>} />;
  return (
    <div className="mx-auto max-w-2xl space-y-3" data-testid="deck-chooser">
      <DeckRow busy={busy} onStart={onStart} t={t as never} k="due" title={t("deckDue")} due={all.due} fresh={0} strong />
      <DeckRow busy={busy} onStart={onStart} t={t as never} k="new" title={t("deckNew")} due={0} fresh={all.fresh} />
      <h2 className="pt-3 font-display text-lg font-semibold">{t("byCourse")}</h2>
      {decks.slice(1).map((c) => (
        <div key={c.key} className="space-y-2">
          <div className="flex items-stretch gap-2"><div className="min-w-0 flex-1"><DeckRow busy={busy} onStart={onStart} t={t as never} k={c.key} title={c.title} due={c.due} fresh={c.fresh} /></div>
            {(c.lessons?.length ?? 0) > 1 && <button type="button" onClick={() => setOpen(open === c.key ? null : c.key)} aria-expanded={open === c.key} className="rounded-2xl bg-surface px-3 text-sm font-semibold shadow-soft">{t("lessons")}</button>}</div>
          {open === c.key && <div className="ml-4 space-y-2">{c.lessons!.map((l) => <DeckRow busy={busy} onStart={onStart} t={t as never} key={l.key} k={l.key} title={l.title} due={l.due} fresh={l.fresh} />)}</div>}
        </div>
      ))}
    </div>
  );
}
