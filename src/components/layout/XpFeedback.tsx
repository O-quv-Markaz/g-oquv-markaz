"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { Mascot } from "@/components/brand/Mascot";
import { useRouter } from "@/i18n/navigation";
import { XP_EVENT, type XpAwardDetail } from "@/lib/xp-client";

/** Animated "+20 XP" chips and the level-up celebration. Mounted once in the shell. */
export function XpFeedback() {
  const t = useTranslations("xp");
  const router = useRouter();
  const [chips, setChips] = useState<{ id: number; n: number }[]>([]);
  const [levelUp, setLevelUp] = useState<number | null>(null);

  const onAward = useCallback((e: Event) => {
    const d = (e as CustomEvent<XpAwardDetail>).detail;
    const id = Date.now() + Math.random();
    setChips((c) => [...c, { id, n: d.awarded }]);
    window.setTimeout(() => setChips((c) => c.filter((x) => x.id !== id)), 2600);
    if (d.leveledUp) {
      setLevelUp(d.level);
      void import("canvas-confetti").then(({ default: confetti }) => {
        confetti({ particleCount: 120, spread: 80, origin: { y: 0.6 }, colors: ["#F04770", "#FFD167", "#06D7A0", "#108AB1"], disableForReducedMotion: true });
      });
    }
    router.refresh(); // sidebar / top bar level bar and the bell pick up the new numbers
  }, [router]);

  useEffect(() => {
    window.addEventListener(XP_EVENT, onAward);
    return () => window.removeEventListener(XP_EVENT, onAward);
  }, [onAward]);
  useEffect(() => {
    if (levelUp === null) return;
    const id = window.setTimeout(() => setLevelUp(null), 6000);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setLevelUp(null);
    window.addEventListener("keydown", esc);
    return () => { window.clearTimeout(id); window.removeEventListener("keydown", esc); };
  }, [levelUp]);

  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 bottom-28 z-[70] flex flex-col items-center gap-2 lg:bottom-10" aria-live="polite" data-testid="xp-chips">
        <AnimatePresence>
          {chips.map((c) => (
            <motion.div key={c.id} initial={{ opacity: 0, y: 24, scale: 0.7 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -30, scale: 0.9 }}
              transition={{ type: "spring", stiffness: 380, damping: 22 }}
              className="flex items-center gap-2 rounded-full bg-gradient-to-b from-[#ffd167] to-[#f5b73b] px-5 py-2 font-display text-lg font-bold text-[#5c3d00] shadow-clay" data-testid="xp-chip">
              <Sparkles className="h-5 w-5" aria-hidden /> {t("chip", { n: c.n })}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      <AnimatePresence>
        {levelUp !== null && (
          <motion.div role="dialog" aria-modal="true" aria-label={t("levelUpTitle", { level: levelUp })} data-testid="level-up"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setLevelUp(null)}
            className="fixed inset-0 z-[80] grid place-items-center bg-ink/50 p-4 backdrop-blur-sm">
            <motion.div initial={{ scale: 0.8, y: 30 }} animate={{ scale: 1, y: 0 }} transition={{ type: "spring", stiffness: 260, damping: 20 }}
              onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-tile bg-surface p-6 text-center shadow-lift">
              <Mascot size={150} mood="celebrate" className="mx-auto" />
              <h2 className="mt-2 text-3xl font-bold">{t("levelUpTitle", { level: levelUp })}</h2>
              <p className="mt-1 text-muted">{t("levelUpText")}</p>
              <button type="button" autoFocus onClick={() => setLevelUp(null)} className="mt-5 rounded-2xl bg-primary px-6 py-3 font-display font-semibold text-white shadow-clay">{t("continue")}</button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
