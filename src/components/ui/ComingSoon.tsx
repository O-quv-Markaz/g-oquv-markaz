import { useTranslations } from "next-intl";
import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

/** Marks any feature the owner has not explicitly requested (yet). */
export function ComingSoon({ className }: { className?: string }) {
  const t = useTranslations("common");
  return (
    <span
      data-grow
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-sun px-2.5 py-0.5 text-[11px] font-extrabold text-deep",
        "shadow-[inset_0_1px_1px_rgb(255_255_255/0.7),0_2px_0_#d9a93f]",
        className,
      )}
    >
      <Sparkles className="h-3 w-3" aria-hidden />
      {t("comingSoon")}
    </span>
  );
}
