import { Check, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { MarkdownView } from "@/components/learning/MarkdownView";
import { cn } from "@/lib/utils";

export interface ReviewRowView {
  id: string; type: string; prompt: string; options: string[]; points: number; correct: boolean; yourAnswer: number | number[] | string | null; correctPositions: number[]; accepted: string[]; explanation: string; earned?: number;
}
/** Per-question review (student results when allowed, teacher detail). Shows the answer given, the right answer and the explanation. */
export function AttemptReview({ rows }: { rows: ReviewRowView[] }) {
  const t = useTranslations("quiz.review");
  return (
    <ol className="space-y-3" data-testid="attempt-review">
      {rows.map((r, i) => {
        const mine = Array.isArray(r.yourAnswer) ? r.yourAnswer : typeof r.yourAnswer === "number" ? [r.yourAnswer] : [];
        return (
          <li key={r.id} className={cn("card p-4", r.correct ? "ring-1 ring-mint/50" : "ring-1 ring-pink/40")} data-testid="review-row" data-correct={r.correct}>
            <p className="flex items-start gap-2 font-display font-semibold"><span className={cn("mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-white", r.correct ? "bg-mint" : "bg-pink")}>{r.correct ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}</span><span>{i + 1}. <span className="font-normal"><MarkdownView>{r.prompt}</MarkdownView></span></span></p>
            {r.type === "FILL_BLANK" ? (
              <div className="mt-2 space-y-1 text-sm"><p>{t("yourAnswer")}: <b>{typeof r.yourAnswer === "string" && r.yourAnswer ? r.yourAnswer : t("noAnswer")}</b></p><p>{t("accepted")}: <b>{r.accepted.join(", ")}</b></p></div>
            ) : (
              <ul className="mt-2 space-y-1">{r.options.map((o, k) => (
                <li key={k} className={cn("flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm", r.correctPositions.includes(k) ? "bg-mint/20" : mine.includes(k) ? "bg-pink/10" : "bg-surface-2")}>
                  <span className="w-4 text-center">{mine.includes(k) ? "●" : "○"}</span><span className="flex-1">{o}</span>{r.correctPositions.includes(k) && <span className="text-xs font-bold text-[#058a68] dark:text-mint">{t("correct")}</span>}</li>))}</ul>
            )}
            {r.explanation && <p className="mt-2 rounded-xl bg-primary/5 px-3 py-2 text-sm"><b>{t("explanation")}:</b> {r.explanation}</p>}
          </li>
        );
      })}
    </ol>
  );
}
