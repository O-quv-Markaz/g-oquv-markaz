"use client";

import { Download, FileSpreadsheet } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

/** Excel / CSV buttons for a list. They carry the filters currently in the address bar; the server applies the same scope as the screen. */
export function ExportMenu({ kind, extra = {}, className }: { kind: "students" | "payments" | "debtors" | "attendance" | "teachers"; extra?: Record<string, string>; className?: string }) {
  const t = useTranslations("rep");
  const locale = useLocale();
  const sp = useSearchParams();
  const q = new URLSearchParams();
  sp.forEach((v, k) => { if (k !== "page" && k !== "tab") q.set(k, v); });
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  q.set("locale", locale);
  const btn = "inline-flex items-center gap-2 rounded-2xl bg-surface px-4 py-2.5 font-display font-semibold shadow-soft transition-shadow hover:shadow-lift";
  return (
    <div className={cn("flex flex-wrap gap-2", className)} data-testid="export-menu">
      <a href={`/api/export/${kind}?${q.toString()}&format=xlsx`} className={btn} download data-testid="export-xlsx"><FileSpreadsheet className="h-4 w-4 text-primary" aria-hidden />{t("exportExcel")}</a>
      <a href={`/api/export/${kind}?${q.toString()}&format=csv`} className={btn} download data-testid="export-csv"><Download className="h-4 w-4 text-primary" aria-hidden />{t("exportCsv")}</a>
    </div>
  );
}
