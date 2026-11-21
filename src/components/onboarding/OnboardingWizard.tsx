"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { completeOnboardingAction, saveAnswerAction } from "@/app/actions/onboarding";
import { Mascot, type Mood } from "@/components/brand/Mascot";
import { Button } from "@/components/ui/Button";
import { ClayTile } from "@/components/ui/ClayIcon";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { FUTURE_GOAL_OTHER_KEY, QUESTIONS, isAnswered, type Answers } from "@/lib/onboarding";
import { cn } from "@/lib/utils";
import { glyphNode } from "./option-icons";
import { LearningSummary } from "./LearningSummary";

const ease = [0.22, 1, 0.36, 1] as const;

export function OnboardingWizard({
  initialAnswers, userName, variant = "page", onDone, onToDashboard,
}: {
  initialAnswers: Answers;
  userName: string;
  variant?: "page" | "dialog";
  onDone?: (a: Answers) => void;
  onToDashboard?: () => void;
}) {
  const t = useTranslations("onboarding");
  const tc = useTranslations("common");
  const reduce = useReducedMotion();
  const [answers, setAnswers] = useState<Answers>(initialAnswers);
  // resume at the first unanswered required question
  const [index, setIndex] = useState(() => {
    if (variant === "dialog") return 0;
    const i = QUESTIONS.findIndex((q) => !isAnswered(q, initialAnswers) && !q.optional);
    return i < 0 ? 0 : i;
  });
  const [dir, setDir] = useState(1);
  const [mood, setMood] = useState<Mood>("happy");
  const [saving, setSaving] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [done, setDone] = useState(false);
  const moodTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const total = QUESTIONS.length;
  const q = QUESTIONS[index]!;
  const answered = isAnswered(q, answers);
  const progress = done ? 100 : (index / total) * 100;

  const react = useCallback((m: Mood) => {
    setMood(m);
    clearTimeout(moodTimer.current);
    moodTimer.current = setTimeout(() => setMood("happy"), 1400);
  }, []);

  const save = useCallback(async (key: string, value: string | string[]) => {
    setSaving(true);
    const res = await saveAnswerAction(key, value).catch(() => ({ ok: false }));
    setSaving(false);
    if (!res.ok) toast.error(t("saveError"));
  }, [t]);

  function choose(id: string) {
    const prev = answers[q.key];
    let next: string | string[];
    if (q.type === "multi") {
      const cur = Array.isArray(prev) ? prev : [];
      next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    } else next = id;
    setAnswers((a) => ({ ...a, [q.key]: next })); // optimistic
    react("excited");
    void save(q.key, next);
  }

  function setOther(text: string) {
    setAnswers((a) => ({ ...a, [FUTURE_GOAL_OTHER_KEY]: text }));
  }

  const go = useCallback((d: 1 | -1) => {
    setDir(d);
    setMood("thinking");
    setIndex((i) => Math.min(total - 1, Math.max(0, i + d)));
  }, [total]);

  async function finish() {
    setFinishing(true);
    // make sure the free-text answer is persisted before completing
    if (answers.futureGoal === "other") await save(FUTURE_GOAL_OTHER_KEY, String(answers[FUTURE_GOAL_OTHER_KEY] ?? ""));
    const res = await completeOnboardingAction().catch(() => ({ ok: false } as { ok: boolean; missing?: string[] }));
    setFinishing(false);
    if (!res.ok) {
      toast.error(t("finishError"));
      const first = QUESTIONS.findIndex((x) => res.missing?.includes(x.key));
      if (first >= 0) { setDir(-1); setIndex(first); }
      return;
    }
    setDone(true);
    clearTimeout(moodTimer.current);
    setMood("celebrate");
    if (!reduce) {
      void import("canvas-confetti").then(({ default: confetti }) => { // loaded only when the survey is finished
        confetti({ particleCount: 140, spread: 80, origin: { y: 0.35 }, colors: ["#F04770", "#F78C6A", "#FFD167", "#06D7A0", "#108AB1"] });
        setTimeout(() => confetti({ particleCount: 80, angle: 60, spread: 60, origin: { x: 0, y: 0.6 } }), 250);
        setTimeout(() => confetti({ particleCount: 80, angle: 120, spread: 60, origin: { x: 1, y: 0.6 } }), 400);
      });
    }
    onDone?.(answers);
  }

  const isLast = index === total - 1;
  const next = () => {
    if (!answered && !q.optional) return;
    if (isLast) void finish();
    else go(1);
  };
  const nextRef = useRef(next);
  nextRef.current = next;

  // keyboard: 1-9 choose, Enter next, ArrowLeft back
  useEffect(() => {
    if (done) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el?.tagName === "INPUT" || el?.tagName === "TEXTAREA";
      if (e.key === "Enter" && !(el?.tagName === "BUTTON")) { e.preventDefault(); nextRef.current(); return; }
      if (typing) return;
      if (/^[1-9]$/.test(e.key)) {
        const id = q.options[Number(e.key) - 1];
        if (id) choose(id);
      } else if (e.key === "ArrowLeft" && index > 0) go(-1);
      else if (e.key === "ArrowRight") nextRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, index, answers, q]);

  const slide = useMemo(() => ({
    initial: (d: number) => ({ opacity: 0, x: reduce ? 0 : d * 60 }),
    animate: { opacity: 1, x: 0 },
    exit: (d: number) => ({ opacity: 0, x: reduce ? 0 : d * -60 }),
  }), [reduce]);

  const bubble = done ? null : mood === "excited" ? "✨" : mood === "thinking" ? "…" : null;

  return (
    <div className={cn("relative flex flex-col", variant === "page" ? "min-h-dvh px-4 py-4 sm:px-8" : "min-h-[70vh]")}>
      {/* top: progress */}
      <div className="mx-auto flex w-full max-w-5xl items-center gap-3">
        <button
          type="button"
          onClick={() => go(-1)}
          disabled={index === 0 || done}
          aria-label={tc("back")}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-surface shadow-soft transition-opacity disabled:opacity-30"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="flex-1">
          <div className="h-4 overflow-hidden rounded-full bg-line/70" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
            <motion.div className="h-full rounded-full bg-gradient-to-r from-primary via-mint to-sun" animate={{ width: `${Math.max(progress, 4)}%` }} transition={{ duration: 0.6, ease }} />
          </div>
        </div>
        <span className="min-w-24 text-right font-display text-sm font-semibold text-muted">
          {done ? <Check className="ml-auto h-5 w-5 text-mint" /> : t("step", { current: index + 1, total })}
        </span>
      </div>

      <div className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-4 py-4 md:grid-cols-[minmax(200px,280px)_minmax(0,1fr)] md:gap-8 lg:gap-12">
        {/* mascot */}
        <div className="flex items-center justify-center gap-3 px-4 md:flex-col md:px-6">
          <motion.div
            key={mood}
            initial={{ scale: 0.92, rotate: mood === "excited" ? -4 : 0 }}
            animate={reduce ? { scale: 1 } : { scale: 1, rotate: 0, y: mood === "celebrate" ? [0, -22, 0, -14, 0] : 0 }}
            transition={{ type: "spring", stiffness: 300, damping: 14, y: { duration: 1.2 } }}
            className="relative"
          >
            <Mascot size={variant === "dialog" ? 130 : 150} mood={mood} className="h-28 w-28 md:h-[220px] md:w-[220px]" />
            {bubble && <span className="absolute -right-2 top-0 rounded-full bg-surface px-2.5 py-0.5 text-lg shadow-soft" aria-hidden>{bubble}</span>}
          </motion.div>
          <p className="hidden max-w-[220px] text-center font-display font-semibold text-muted md:block">{done ? "" : t("title")}</p>
        </div>

        {/* question */}
        <div className="min-w-0">
          <AnimatePresence mode="wait" custom={dir} initial={false}>
            {done ? (
              <motion.div key="done" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease }}>
                <h1 className="text-balance text-4xl font-bold sm:text-5xl">{t("doneTitle", { name: userName.split(" ")[0] ?? userName })}</h1>
                <p className="mt-2 text-lg text-muted">{t("doneSubtitle")}</p>
                <h2 className="mb-3 mt-6 text-xl font-semibold">{t("summary.title")}</h2>
                <LearningSummary answers={answers} />
                {onToDashboard && (
                  <Button variant="sun" className="mt-8 w-full sm:w-auto" onClick={onToDashboard}>
                    {t("toDashboard")} <ArrowRight className="h-5 w-5" />
                  </Button>
                )}
              </motion.div>
            ) : (
              <motion.div key={q.key} custom={dir} variants={slide} initial="initial" animate="animate" exit="exit" transition={{ duration: 0.35, ease }}>
                <h1 className="text-balance text-3xl font-bold sm:text-4xl">{t(`q.${q.key}.title` as never)}</h1>
                <p className="mt-1.5 text-muted">
                  {q.type === "multi" ? t("hintMulti") : t("hintSingle")}
                  {q.optional && <span> · {tc("optional")}</span>}
                </p>
                <div className={cn("mt-6 grid gap-3", q.options.length > 6 ? "grid-cols-2 lg:grid-cols-3" : "grid-cols-2", q.options.length <= 3 && "sm:grid-cols-3", q.options.length === 4 && "sm:grid-cols-2 lg:grid-cols-4", q.options.length >= 5 && q.options.length <= 6 && "lg:grid-cols-3")} role={q.type === "multi" ? "group" : "radiogroup"} aria-label={t(`q.${q.key}.title` as never)}>
                  {q.options.map((id, n) => {
                    const sel = q.type === "multi" ? (answers[q.key] as string[] | undefined)?.includes(id) : answers[q.key] === id;
                    return (
                      <motion.button
                        key={id}
                        type="button"
                        role={q.type === "multi" ? "checkbox" : "radio"}
                        aria-checked={!!sel}
                        onClick={() => choose(id)}
                        whileHover={reduce ? undefined : { y: -4 }}
                        whileTap={{ scale: 0.97 }}
                        initial={{ opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.04 * n, duration: 0.35, ease }}
                        className={cn(
                          "relative flex flex-col items-start gap-3 rounded-[22px] p-4 text-left shadow-soft transition-[box-shadow,background-color] hover:shadow-lift sm:flex-row sm:items-center",
                          sel ? "bg-primary/10 ring-[3px] ring-primary" : "bg-surface",
                        )}
                      >
                        <ClayTile tone={n} size={52}>{glyphNode(q.key, id, 52)}</ClayTile>
                        <span className="font-display text-base font-semibold leading-snug">{t(`q.${q.key}.options.${id}` as never)}</span>
                        <span className="absolute right-3 top-3 hidden h-5 min-w-5 place-items-center rounded-md bg-line/70 px-1 text-[11px] font-bold text-muted md:grid">{n + 1}</span>
                        {sel && (
                          <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="absolute -right-1.5 -top-1.5 grid h-7 w-7 place-items-center rounded-full bg-primary text-white shadow-clay">
                            <Check className="h-4 w-4" strokeWidth={3} />
                          </motion.span>
                        )}
                      </motion.button>
                    );
                  })}
                </div>

                {q.otherOption && answers[q.key] === q.otherOption && (
                  <motion.input
                    autoFocus
                    initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
                    value={String(answers[FUTURE_GOAL_OTHER_KEY] ?? "")}
                    maxLength={120}
                    onChange={(e) => setOther(e.target.value)}
                    onBlur={(e) => void save(FUTURE_GOAL_OTHER_KEY, e.target.value)}
                    placeholder={t("otherPlaceholder")}
                    aria-label={t("otherPlaceholder")}
                    className="mt-4 w-full rounded-2xl bg-surface px-4 py-3.5 shadow-soft outline-none focus:ring-4 focus:ring-primary/30"
                  />
                )}
                {q.key === "currentLevel" && answers[q.key] === "unknown" && (
                  <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl bg-sun/20 px-4 py-3 font-semibold">
                    {t("placementNote")} <ComingSoon />
                  </motion.p>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* bottom actions */}
      {!done && (
        <div className="sticky bottom-0 -mx-4 mt-auto border-t border-line/60 bg-bg/80 px-4 py-3 backdrop-blur sm:-mx-8 sm:px-8">
          <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 text-sm text-muted" aria-live="polite">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4 text-mint" />} {saving ? tc("loading") : t("saving")}
            </span>
            <div className="flex items-center gap-2">
              {q.optional && !answered && (
                <Button variant="ghost" type="button" onClick={() => (isLast ? void finish() : go(1))}>{tc("skip")}</Button>
              )}
              <Button type="button" onClick={next} disabled={(!answered && !q.optional) || finishing}>
                {finishing && <Loader2 className="h-5 w-5 animate-spin" />}
                {isLast ? tc("finish") : tc("next")} <ArrowRight className="h-5 w-5" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
