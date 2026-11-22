"use client";

import { ArrowLeft, ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { emitXp } from "@/lib/xp-client";
import { completeLessonAction } from "@/app/actions/learning";
import { Button } from "@/components/ui/Button";
import { Link, useRouter } from "@/i18n/navigation";

/** Previous / Next and "Mark as complete" with a small celebration and the updated course progress. */
export function LessonFooter({ lessonId, courseId, completed, prev, next }: { lessonId: string; courseId: string; completed: boolean; prev: string | null; next: string | null }) {
  const t = useTranslations("lrn.learn");
  const router = useRouter();
  const [done, setDone] = useState(completed);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, start] = useTransition();
  function complete() {
    start(async () => {
      const r = await completeLessonAction(lessonId);
      if (!r.ok) return void toast.error(t("fileHidden"));
      setDone(true); setInfo(t("doneProgress", { done: r.done, total: r.total })); toast.success(t("doneToast"));
      void import("canvas-confetti").then(({ default: confetti }) => confetti({ particleCount: 70, spread: 60, origin: { y: 0.75 }, colors: ["#F04770", "#FFD167", "#06D7A0", "#108AB1"], disableForReducedMotion: true }));
      emitXp({ awarded: r.xp, level: r.level, leveledUp: r.leveledUp });
      router.refresh();
    });
  }
  return (
    <div className="mt-8 space-y-4" data-testid="lesson-footer">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-surface p-4 shadow-soft">
        {done ? (
          <p className="flex items-center gap-2 font-display text-lg font-semibold text-[#058a68] dark:text-mint" data-testid="lesson-completed"><CheckCircle2 className="h-6 w-6" />{t("completed")}{info && <span className="text-base font-semibold text-muted"> · {info}</span>}</p>
        ) : (
          <Button type="button" variant="sun" onClick={complete} disabled={pending} data-testid="mark-complete">{pending ? <Loader2 className="h-5 w-5 animate-spin" /> : <CheckCircle2 className="h-5 w-5" />}{t("markComplete")}</Button>
        )}
      </div>
      <div className="flex flex-wrap justify-between gap-3">
        {prev ? <Link href={`/learn/${courseId}/${prev}`} className="inline-flex items-center gap-2 rounded-2xl bg-surface px-5 py-3 font-display font-semibold shadow-soft hover:shadow-lift" data-testid="lesson-prev"><ArrowLeft className="h-4 w-4" />{t("prev")}</Link> : <span />}
        {next ? <Link href={`/learn/${courseId}/${next}`} className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 font-display font-semibold text-white shadow-clay" data-testid="lesson-next">{t("next")}<ArrowRight className="h-4 w-4" /></Link>
          : <Link href={`/learn/${courseId}`} className="inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 font-display font-semibold text-white shadow-clay">{t("finishCourse")}<ArrowRight className="h-4 w-4" /></Link>}
      </div>
    </div>
  );
}
