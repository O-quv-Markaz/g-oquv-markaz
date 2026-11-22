"use client";

import { Printer } from "lucide-react";
import { useTranslations } from "next-intl";

export function PrintButton({ className }: { className?: string }) {
  const t = useTranslations("rep");
  return <button type="button" onClick={() => window.print()} data-testid="print-now" className={className ?? "inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-2.5 font-display font-semibold text-white shadow-clay"}><Printer className="h-4 w-4" aria-hidden />{t("printNow")}</button>;
}
