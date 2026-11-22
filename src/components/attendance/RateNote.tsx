import { Info } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/** One sentence explaining the single attendance-rate rule, shown wherever a rate appears. */
export function RateNote({ className }: { className?: string }) {
  const t = useTranslations("att");
  return <p className={cn("flex items-start gap-1.5 text-xs text-muted", className)} data-testid="rate-note"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{t("rateNote")}</p>;
}
