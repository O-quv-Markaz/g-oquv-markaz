"use client";

import { Send, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Link } from "@/i18n/navigation";

/** Shown to users whose phone is not verified yet. Dismissible (remembered for the browser session). */
export function VerifyBanner() {
  const t = useTranslations("tg.banner");
  const [hidden, setHidden] = useState(true);
  useEffect(() => setHidden(sessionStorage.getItem("tg-banner") === "1"), []);
  if (hidden) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-sun/25 px-4 py-3 text-[#8a6100]" role="region" aria-label={t("title")} data-testid="verify-banner">
      <Send className="h-5 w-5 shrink-0" aria-hidden /><p className="min-w-0 flex-1 font-semibold">{t("text")}</p>
      <Link href="/verify-phone" className="rounded-xl bg-white/70 px-3 py-1.5 font-display text-sm font-bold hover:bg-white" data-testid="verify-banner-link">{t("action")}</Link>
      <button type="button" aria-label={t("dismiss")} onClick={() => { sessionStorage.setItem("tg-banner", "1"); setHidden(true); }} className="grid h-8 w-8 place-items-center rounded-xl hover:bg-white/60" data-testid="verify-banner-dismiss"><X className="h-4 w-4" /></button>
    </div>
  );
}
